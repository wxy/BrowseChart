import { Logger } from '../utils/logger.js';
import { _, _Error } from '../utils/i18n.js';
import { overlapsSession, sessionLastTime } from './query.js';
import type { SessionSummary } from '../../types/session-types.js';

const logger = new Logger('CalendarSessionSelector');

interface CalendarSelection {
  readonly byDay: boolean;
  readonly day: number | undefined;
  selectDay(day: number): void;
  selectSession?(id: string, day: number): Promise<unknown>;
}

/**
 * 日历会话选择器
 * 轻量级月历形式的会话选择控件
 * 提供简洁的日历界面，以可视化方式显示会话日期分布
 * 从会话开始日或跨日继续记录的日期选择会话
 */
export class CalendarSessionSelector {
  private container: HTMLElement | null = null;
  private currentMonth: number = new Date().getMonth();
  private currentYear: number = new Date().getFullYear();
  private sessions: SessionSummary[] = [];
  private selectedSessionId: string | null = null; // 当前会话ID
  private latestSessionId: string | null = null;   // 最新会话ID - 新增
  private isLoading: boolean = false;
  private lastUpdateHash: string | null = null;
  private displayedDate?: number;
  private onSelection?: () => void;
  
  // 绑定this的事件处理函数
  private boundHandleCellClick = this.handleCellClick.bind(this);
  private boundHandlePrevMonth = () => this.navigateMonth(-1);
  private boundHandleNextMonth = () => this.navigateMonth(1);
  
  /**
   * 构造函数
   * @param visualizer 可视化器实例
   */
  constructor(private selection: CalendarSelection) {}
  
  /**
   * 获取本地化的月份名称列表
   */
  private getMonthNames(): string[] {
    return [
      _('calendar_month_jan', '1月'),
      _('calendar_month_feb', '2月'),
      _('calendar_month_mar', '3月'),
      _('calendar_month_apr', '4月'),
      _('calendar_month_may', '5月'),
      _('calendar_month_jun', '6月'),
      _('calendar_month_jul', '7月'),
      _('calendar_month_aug', '8月'),
      _('calendar_month_sep', '9月'),
      _('calendar_month_oct', '10月'),
      _('calendar_month_nov', '11月'),
      _('calendar_month_dec', '12月')
    ];
  }
  
  /**
   * 初始化日历会话选择器
   * @param containerId 容器元素ID或容器元素
   */
  public initialize(onSelection: () => void): void {
    this.container = document.getElementById('calendar-session-selector');
    
    if (!this.container) {
      logger.error(_('calendar_selector_container_not_found', '日历选择器容器未找到'));
      return;
    }
    
    this.onSelection = onSelection;

    // 创建日历结构
    this.createCalendarStructure();
    
    // 渲染日历天数
    this.renderCalendarDays();
    
    // 设置事件监听器
    this.setupEventListeners();
    
    logger.log(_('calendar_session_selector_initialized', '日历会话选择器已初始化'));
  }
  
  /**
   * 创建日历基础结构
   */
  private createCalendarStructure(): void {
    if (!this.container) return;
    
    // 清空容器
    while (this.container.firstChild) {
      this.container.removeChild(this.container.firstChild);
    }
    
    // 创建日历头部
    const calendarHeader = document.createElement('div');
    calendarHeader.className = 'calendar-header';
    
    // 创建上个月按钮
    const prevButton = document.createElement('button');
    prevButton.className = 'month-nav prev';
    prevButton.title = _('calendar_prev_month', '上个月');
    prevButton.textContent = '◀';
    calendarHeader.appendChild(prevButton);
    
    // 创建月份标题
    const monthTitle = document.createElement('h3');
    monthTitle.className = 'current-month';
  monthTitle.textContent = _('calendar_month_year', '{0}年{1}月', `${this.currentYear}`, `${this.currentMonth + 1}`);
    calendarHeader.appendChild(monthTitle);
    
    // 创建下个月按钮
    const nextButton = document.createElement('button');
    nextButton.className = 'month-nav next';
    nextButton.title = _('calendar_next_month', '下个月');
    nextButton.textContent = '▶';
    calendarHeader.appendChild(nextButton);
    
    // 添加日历头部到容器
    this.container.appendChild(calendarHeader);
    
    // 创建日历网格
    const calendarGrid = document.createElement('div');
    calendarGrid.className = 'calendar-grid';
    
    // 添加星期标题
    const weekdays = [
      _('calendar_sunday', '日'),
      _('calendar_monday', '一'), 
      _('calendar_tuesday', '二'),
      _('calendar_wednesday', '三'),
      _('calendar_thursday', '四'),
      _('calendar_friday', '五'),
      _('calendar_saturday', '六')
    ];
    weekdays.forEach(day => {
      const weekday = document.createElement('div');
      weekday.className = 'weekday';
      weekday.textContent = day;
      calendarGrid.appendChild(weekday);
    });
    
    // 添加日历网格到容器
    this.container.appendChild(calendarGrid);
    
    // 创建加载指示器
    const loadingElement = document.createElement('div');
    loadingElement.className = 'calendar-loading';
    loadingElement.style.display = this.isLoading ? 'flex' : 'none';
    
    const spinner = document.createElement('div');
    spinner.className = 'spinner';
    loadingElement.appendChild(spinner);
    
    const loadingText = document.createElement('span');
    loadingText.textContent = _('calendar_loading_data', '加载会话数据...');
    loadingElement.appendChild(loadingText);
    
    // 添加加载指示器到容器
    this.container.appendChild(loadingElement);
    
    // 创建会话列表容器
    this.createSessionListContainer();
  }
  
  /**
   * 创建会话列表容器
   */
  private createSessionListContainer(): void {
    if (!this.container) return;
    
    // 如果已经存在就不再创建
    if (document.getElementById('session-list-container')) return;
    
    // 创建会话列表容器
    const listContainer = document.createElement('div');
    listContainer.className = 'session-list-container';
    listContainer.id = 'session-list-container';
    listContainer.style.display = 'none';
    
    // 创建标题区域
    const header = document.createElement('div');
    header.className = 'session-list-header';
    
    const title = document.createElement('h4');
    title.className = 'session-list-title';
    title.textContent = _('calendar_select_session', '选择会话');
    header.appendChild(title);
    
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'session-list-close';
    closeButton.id = 'session-list-close';
    closeButton.textContent = '×';
    closeButton.setAttribute('aria-label', _('content_close', '关闭'));
    closeButton.addEventListener('click', () => this.hideSessionList());
    header.appendChild(closeButton);
    
    listContainer.appendChild(header);
    
    // 创建会话列表
    const sessionList = document.createElement('div');
    sessionList.className = 'session-list';
    sessionList.id = 'session-list';
    
    listContainer.appendChild(sessionList);
    
    // 添加会话列表容器到日历容器
    this.container.appendChild(listContainer);
  }
  
  /**
   * 更新日历选择器
   * @param sessionList 会话列表
   * @param currentSessionId 当前选中的会话ID
   * @param latestSessionId 最新活跃的会话ID
   */
  public update(sessionList: SessionSummary[] = [], currentSessionId?: string, latestSessionId?: string): void {
    if (!this.container) {
      logger.warn(_('calendar_container_not_exists', '日历容器不存在，无法更新'));
      return;
    }
    
    // 创建当前更新的哈希值，包含最新会话ID
    const selectedTime = this.selection.day;
    const updateHash = `${this.selection.byDay}-${selectedTime}-${currentSessionId}-${latestSessionId}-${sessionList.map(s => [s.id, s.startTime, sessionLastTime(s)]).join(',')}`;
    
    // 如果与上次更新相同，跳过更新
    if (this.lastUpdateHash === updateHash) {
      logger.debug(_('calendar_skip_duplicate_update', '跳过重复的日历选择器更新'));
      return;
    }
    
    this.lastUpdateHash = updateHash;
    const selectionChanged = this.displayedDate !== selectedTime;
    this.displayedDate = selectedTime;
    
    logger.log(_('calendar_update', '更新日历选择器，会话数量: {0}'), sessionList.length);
    
    // 显示加载指示器
    this.setLoading(true);
    
    requestAnimationFrame(() => {
      this.sessions = sessionList;
      this.selectedSessionId = currentSessionId || null;
      this.latestSessionId = latestSessionId || null; // 保存最新会话ID
      
      // 如果有当前选中会话，定位到会话所在月份
      if (selectionChanged && selectedTime !== undefined) {
        const date = new Date(selectedTime);
        this.currentMonth = date.getMonth();
        this.currentYear = date.getFullYear();
      }
      
      // 强制确保日历结构存在
      if (!this.container?.querySelector('.calendar-grid')) {
        logger.warn(_('calendar_grid_missing', '日历网格不存在，重新创建结构'));
        this.createCalendarStructure();
      }
      
      this.renderCalendarDays();
      this.setLoading(false); // 隐藏加载指示器
      
      logger.log(_('calendar_update_complete', '日历会话选择器更新完成'));
    });
  }
  
  /**
   * 渲染日历天数
   */
  private renderCalendarDays(): void {
    const calendarGrid = this.container?.querySelector('.calendar-grid');
    if (!calendarGrid) return;
    
    // 更新月份标题
    const monthHeader = this.container?.querySelector('.current-month');
    if (monthHeader) {
      monthHeader.textContent = _('calendar_month_year', '{0}年{1}月', `${this.currentYear}`, `${this.currentMonth + 1}`);
    }
    
    // 移除旧的日期单元格
    const existingCells = calendarGrid.querySelectorAll('.day-cell');
    existingCells.forEach(cell => cell.remove());
    
    // 计算日历参数
    const firstDay = new Date(this.currentYear, this.currentMonth, 1);
    const lastDay = new Date(this.currentYear, this.currentMonth + 1, 0);
    const daysInMonth = lastDay.getDate();
    const firstWeekday = firstDay.getDay();
    
    // 分析会话数据
    const sessionsByDate = this.analyzeSessionDates();
    
    // 使用DocumentFragment提高性能
    const fragment = document.createDocumentFragment();
    
    // 生成上个月填充日期
    const prevMonthDays = firstWeekday;
    const prevMonthLastDate = new Date(this.currentYear, this.currentMonth, 0).getDate();
    for (let i = prevMonthDays - 1; i >= 0; i--) {
      const dayNumber = prevMonthLastDate - i;
      const cell = this.createDayCell(dayNumber, 'other-month');
      fragment.appendChild(cell);
    }
    
    // 生成当月日期
    const today = new Date();
    for (let day = 1; day <= daysInMonth; day++) {
      // 创建日期字符串
      const date = new Date(this.currentYear, this.currentMonth, day);
      const dateStr = this.formatDate(date);
      
      // 确定单元格类名
      let className = '';
      
      // 当前日期高亮
      if (today.getDate() === day && 
          today.getMonth() === this.currentMonth && 
          today.getFullYear() === this.currentYear) {
        className += ' current-day';
      }
      
      // 会话开始日
      if (sessionsByDate[dateStr]?.hasStart) {
        className += ' session-start';
      }
      
      // 会话持续日
      if (sessionsByDate[dateStr]?.hasContinue) {
        className += ' session-continue';
      }
      
      // 选中日期
      if (this.isSelectedDate(date)) {
        className += ' selected-day';
      }
      
      // 最新会话日期 - 新增
      if (this.isLatestDate(date)) {
        className += ' latest-day';
      }

      // 创建并添加单元格
      const cell = this.createDayCell(day, className.trim(), dateStr);
      
      const sessionIds = sessionsByDate[dateStr]?.sessionIds;
      if (sessionIds) {
        cell.dataset.sessionId = sessionIds[0];
        cell.dataset.sessionIds = JSON.stringify(sessionIds);
        if (sessionIds.length > 1) {
          const multiIndicator = document.createElement('span');
          multiIndicator.className = 'multi-session-indicator';
          multiIndicator.textContent = sessionIds.length.toString();
          cell.appendChild(multiIndicator);
        }
      }

      fragment.appendChild(cell);
    }
    
    // 填充下个月的日期
    const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
    const nextMonthDays = totalCells - (firstWeekday + daysInMonth);
    for (let i = 1; i <= nextMonthDays; i++) {
      const cell = this.createDayCell(i, 'other-month');
      fragment.appendChild(cell);
    }
    
    // 一次性添加所有单元格到网格
    calendarGrid.appendChild(fragment);
    
    logger.log(_('calendar_days_rendered', '日历天数渲染完成，本月共{0}天'), daysInMonth);
  }
  /**
   * 判断日期是否为最新会话的开始日期
   */
  private isLatestDate(date: Date): boolean {
    if (!this.latestSessionId) return false;
    
    const latestSession = this.sessions.find(s => s.id === this.latestSessionId);
    if (!latestSession) return false;
    
    const sessionDate = new Date(latestSession.startTime);
    return this.dateToString(date) === this.dateToString(sessionDate);
  }
  /**
   * 创建单个日期单元格
   */
  private createDayCell(dayNumber: number, className: string = '', dateStr?: string): HTMLElement {
    const dayButton = !!dateStr && (this.selection.byDay || className.includes('session-start') || className.includes('session-continue'));
    const cell = document.createElement(dayButton ? 'button' : 'div');
    cell.className = `day-cell${className ? ' ' + className : ''}`;
    if (dateStr) {
      cell.dataset.date = dateStr;
      if (dayButton) {
        cell.setAttribute('type', 'button');
        cell.setAttribute('aria-label', dateStr);
        cell.setAttribute('aria-pressed', String(className.includes('selected-day')));
      }
    }
    
    const numberDiv = document.createElement('span');
    numberDiv.className = 'day-number';
    numberDiv.textContent = String(dayNumber);
    cell.appendChild(numberDiv);
    
    // 为会话开始日添加视觉指示
    if (className.includes('session-start')) {
      const indicator = document.createElement('span');
      indicator.className = 'session-indicator';
  
      // 为不同类型的会话添加不同的视觉效果
      if (className.includes('selected-day') && className.includes('latest-day')) {
        // 当前会话和最新会话是同一个
        indicator.classList.add('current-latest-indicator');
      } else if (className.includes('selected-day')) {
        // 仅当前会话
        indicator.classList.add('current-indicator');
      } else if (className.includes('latest-day')) {
        // 仅最新会话
        indicator.classList.add('latest-indicator'); 
      }
      
      if (className.includes('latest-day') && className.includes('selected-day')) {
        cell.title = _('calendar_current_and_latest_session', '当前查看会话 & 最新活跃会话');
      } else if (className.includes('latest-day')) {
        cell.title = _('calendar_latest_session', '最新活跃会话');
      } else if (className.includes('selected-day')) {
        cell.title = _('calendar_current_session', '当前查看会话');
      }
      cell.appendChild(indicator);
    }
    
    return cell;
  }
  
  /** 只展开可见月份内的本地日期，跨月会话从当月第一天起算。 */
  private analyzeSessionDates() {
    const result: Record<string, { hasStart: boolean; hasContinue: boolean; sessionIds: string[] }> = {};
    const month: [number, number] = [
      new Date(this.currentYear, this.currentMonth, 1).getTime(),
      new Date(this.currentYear, this.currentMonth + 1, 1).getTime(),
    ];
    for (const session of this.sessions) {
      if (!overlapsSession(session, month)) continue;
      const date = new Date(Math.max(month[0], session.startTime));
      date.setHours(0, 0, 0, 0);
      const end = sessionLastTime(session);
      while (date.getTime() < month[1] && date.getTime() <= end) {
        const entry = result[this.formatDate(date)] ??= { hasStart: false, hasContinue: false, sessionIds: [] };
        if (session.startTime >= date.getTime()) entry.hasStart = true;
        else entry.hasContinue = true;
        entry.sessionIds.push(session.id);
        date.setDate(date.getDate() + 1);
      }
    }
    return result;
  }

  /**
   * 判断日期是否为当前选择的日期
   */
  private isSelectedDate(date: Date): boolean {
    const selectedTime = this.selection.day;
    return selectedTime !== undefined && this.dateToString(date) === this.dateToString(new Date(selectedTime));
  }
  
  /**
   * 设置事件监听器
   */
  private setupEventListeners(): void {
    if (!this.container) return;
    
    // 先移除可能存在的旧事件监听器
    this.removeEventListeners();
    
    // 月份导航
    const prevButton = this.container.querySelector('.month-nav.prev');
    const nextButton = this.container.querySelector('.month-nav.next');
    
    if (prevButton) {
      prevButton.addEventListener('click', this.boundHandlePrevMonth);
    }
    
    if (nextButton) {
      nextButton.addEventListener('click', this.boundHandleNextMonth);
    }
    
    // 日期单元格点击 - 使用事件委托
    const grid = this.container.querySelector('.calendar-grid') as HTMLElement;
    if (grid) {
      grid.addEventListener('click', this.boundHandleCellClick);
    }
  }
  
  /**
   * 移除事件监听器
   */
  private removeEventListeners(): void {
    if (!this.container) return;
    
    // 月份导航
    const prevButton = this.container.querySelector('.month-nav.prev');
    const nextButton = this.container.querySelector('.month-nav.next');
    
    if (prevButton) {
      prevButton.removeEventListener('click', this.boundHandlePrevMonth);
    }
    
    if (nextButton) {
      nextButton.removeEventListener('click', this.boundHandleNextMonth);
    }
    
    // 日期单元格点击
    const grid = this.container.querySelector('.calendar-grid') as HTMLElement;
    if (grid) {
      grid.removeEventListener('click', this.boundHandleCellClick);
    }
  }
  
  /**
   * 处理日期单元格点击
   */
  private handleCellClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    const cell = target.closest('.day-cell') as HTMLElement;

    if (!cell?.dataset.date) return;
    const day = new Date(`${cell.dataset.date}T00:00:00`).getTime();
    if (this.selection.byDay) {
      this.onSelection?.();
      this.selection.selectDay(day);
      return;
    }
    if (!cell.dataset.sessionIds) return;
    const ids: string[] = JSON.parse(cell.dataset.sessionIds);
    if (ids.length > 1) this.showSessionList(ids, day);
    else this.selectSession(ids[0], day);
  }

  /**
   * 显示指定日期的会话列表
   */
  private showSessionList(sessionIds: string[], day: number): void {
    // 获取列表容器
    const listContainer = document.getElementById('session-list-container');
    const sessionList = document.getElementById('session-list');
    if (!listContainer || !sessionList) {
      logger.error(_('calendar_session_list_container_missing', '找不到会话列表容器元素'));
      return;
    }
    
    // 清空现有内容
    while (sessionList.firstChild) {
      sessionList.removeChild(sessionList.firstChild);
    }
    
    const date = new Date(day);
    const title = listContainer.querySelector('.session-list-title');
    if (title) {
      title.textContent = _('calendar_sessions_for_date', '{0}年{1}月{2}日的会话', `${date.getFullYear()}`, `${date.getMonth() + 1}`, `${date.getDate()}`);
    }

    // 为每个会话创建列表项
    for (const sessionId of sessionIds) {
      const session = this.sessions.find(s => s.id === sessionId);
      if (!session) continue;
      
      // 创建列表项容器
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'session-list-item';
      item.dataset.sessionId = sessionId;
      
      // 格式化会话时间
      const startTime = new Date(session.startTime);
      const timeStr = startTime.toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit'
      });
      
      // 创建时间元素
      const timeElement = document.createElement('div');
      timeElement.className = 'session-time';
      timeElement.textContent = timeStr;
      item.appendChild(timeElement);
      
      // 创建详情容器
      const infoElement = document.createElement('div');
      infoElement.className = 'session-info';
      
      // 计算会话时长
      let durationStr = _('calendar_session_in_progress', '进行中');
      if (session.endTime) {
        const endTime = new Date(session.endTime);
        const durationMs = endTime.getTime() - startTime.getTime();
        const durationMin = Math.floor(durationMs / 60000);
        
        if (durationMin < 1) {
          durationStr = _('calendar_duration_less_than_minute', '不足1分钟');
        } else if (durationMin < 60) {
          durationStr = _('calendar_duration_minutes', '{0}分钟', `${durationMin}`);
        } else {
          const hours = Math.floor(durationMin / 60);
          const mins = durationMin % 60;
          durationStr = mins > 0 ? 
            _('calendar_duration_hours_minutes', '{0}小时 {1}分钟', `${hours}`, `${mins}`) :
            _('calendar_duration_hours', '{0}小时', `${hours}`);
        }
      }
      
      // 添加持续时间
      const durationElement = document.createElement('span');
      durationElement.className = 'session-duration';
      durationElement.textContent = durationStr;
      infoElement.appendChild(durationElement);
      
      item.appendChild(infoElement);
      
      // 添加点击事件
      item.addEventListener('click', () => {
        this.selectSession(sessionId, day);
      });
      
      // 添加到列表中
      sessionList.appendChild(item);
    }
    
    // 显示列表容器
    listContainer.style.display = 'block';
    
  }

  hideSessionList(): void {
    const list = document.getElementById('session-list-container');
    if (list) list.style.display = 'none';
  }

  /**
   * 月份导航
   */
  private navigateMonth(delta: number): void {
    this.hideSessionList();
    this.currentMonth += delta;
    
    if (this.currentMonth > 11) {
      this.currentMonth = 0;
      this.currentYear++;
    } else if (this.currentMonth < 0) {
      this.currentMonth = 11;
      this.currentYear--;
    }
    
    this.renderCalendarDays();
  }
  
  /**
   * 选择会话
   */
  private selectSession(sessionId: string, day: number): void {
    this.selectedSessionId = sessionId;
    
    // 调用会话服务加载选中会话
    this.onSelection?.();
    this.selection.selectSession?.(sessionId, day)
      .then(() => {
        logger.log(_('calendar_session_selected', '会话已选择: {0}'), sessionId);
        this.renderCalendarDays(); // 更新选中状态
      })
      .catch(error => {
        logger.error(_('calendar_load_session_failed', '加载会话失败: {0}'), error);
      });
  }
  
  /**
   * 设置加载状态
   */
  private setLoading(loading: boolean): void {
    this.isLoading = loading;
    
    const loadingElement = this.container?.querySelector('.calendar-loading') as HTMLElement;
    if (loadingElement) {
      loadingElement.style.display = loading ? 'flex' : 'none';
    }
  }
  
  /**
   * 格式化日期为字符串 (YYYY-MM-DD)
   */
  private formatDate(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
  
  /**
   * 将日期转为年月日字符串（用于比较）
   */
  private dateToString(date: Date): string {
    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  }
  
  /**
   * 清理资源，移除事件监听器
   * 在组件销毁前调用
   */
  public dispose(): void {
    this.removeEventListeners();
    logger.log(_('calendar_disposed', '日历会话选择器资源已清理'));
  }
}
