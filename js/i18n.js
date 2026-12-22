/**
 * 中英文双语
 * - 语言设置：'auto'（跟随系统）| 'zh' | 'en'，保存在 localStorage
 * - t(key, vars)：取文案，支持 {name} 占位符；文案也可以是函数 (vars) => string
 */

const STORE_KEY = 'bp.lang';

const zh = {
  appName: '血压日记',
  appDesc: '拍一张血压计照片，自动识别读数并记录。数据仅保存在本机。',
  'tab.home': '概览', 'tab.history': '记录', 'tab.trends': '趋势', 'tab.settings': '设置',
  'title.home': '血压日记', 'title.history': '全部记录', 'title.trends': '趋势分析', 'title.settings': '设置',
  'nav.label': '主导航', 'nav.add': '拍照或选择照片识别',

  sys: '收缩压', dia: '舒张压', pulse: '脉搏', sysShort: '高压', diaShort: '低压',
  mmHg: 'mmHg', bpm: '次/分', times: '次', timesN: '{n} 次',

  'level.low': '偏低', 'level.normal': '正常', 'level.elevated': '正常高值',
  'level.h1': '1级高血压', 'level.h2': '2级高血压', 'level.h3': '3级高血压',

  'home.installHint': '在 Safari 中点「分享」→「添加到主屏幕」，像 App 一样使用，并防止本地数据被清理。',
  'home.emptyTitle': '拍一张血压计照片，开始记录',
  'home.emptyDesc': '自动识别收缩压、舒张压和脉搏，并以照片拍摄时间作为测量时间。',
  'home.pick': '拍照 / 选照片', 'home.manual': '手动录入',
  'home.tipsTitle': '拍照小技巧',
  'home.tip1': '正对屏幕拍摄，让屏幕占画面一半以上',
  'home.tip2': '避开灯光反光，保持对焦清晰',
  'home.tip3': '可一次选择多张照片批量导入',
  'home.latest': '最近一次',
  'home.week': '近 7 天', 'home.weekEmpty': '近 7 天没有记录',
  'home.avgBp': '平均血压', 'home.avgPulse': '平均脉搏', 'home.count': '测量次数',
  'home.recent': '最近记录', 'home.viewAll': '查看全部',
  'home.scan': '拍照识别', 'add.label': '添加记录', 'add.album': '从相册选择',

  'row.photo': '照片识别', 'row.manual': '手动录入',

  'history.emptyTitle': '还没有记录', 'history.emptyDesc': '点击下方相机按钮拍照识别',

  'trends.range7': '7天', 'trends.range30': '30天', 'trends.range90': '90天', 'trends.rangeAll': '全部',
  'trends.emptyTitle': '这段时间没有数据', 'trends.emptyDesc': '记录几次后即可查看趋势',
  'trends.bpChart': '血压趋势', 'trends.pulseChart': '脉搏',
  'trends.ref': '家庭血压界值 135/85',
  'trends.stats': '统计',
  'trends.sysRange': '收缩压范围', 'trends.diaRange': '舒张压范围',
  'trends.morning': '晨间均值', 'trends.morningHint': '4–12 点',
  'trends.evening': '晚间均值', 'trends.eveningHint': '18 点后',
  'trends.overRate': '≥135/85 占比',
  'trends.dist': '分级分布',
  'trends.distNote': '分级参考《中国高血压防治指南》，仅供参考，不构成医疗建议。',
  'trends.table': '数据表', 'trends.expand': '展开', 'trends.collapse': '收起',
  'trends.time': '时间',
  'chart.empty': '暂无数据', 'chart.aria': '{names}趋势图',

  'settings.language': '语言', 'settings.langAuto': '跟随系统',
  'settings.data': '数据', 'settings.recordCount': '共 {n} 条记录',
  'settings.localOnly': '所有数据仅保存在本机浏览器，不会上传到任何服务器',
  'settings.exportCsv': '导出 CSV', 'settings.backup': '备份 JSON',
  'settings.restore': '从备份恢复', 'settings.clear': '清空数据',
  'settings.install': '安装与存储',
  'settings.storage': '存储状态',
  'settings.persisted': '已开启持久化存储', 'settings.standalone': '已安装为主屏幕应用', 'settings.volatile': '普通网页存储，可能被浏览器清理',
  'settings.installIOS': '在 Safari 中打开 → 点底部「分享」→「添加到主屏幕」。安装后可离线使用，且数据不会被 Safari 的 7 天清理策略删除。',
  'settings.installOther': '在浏览器菜单中选择「安装应用」或「添加到主屏幕」即可离线使用。',
  'settings.backupTip': '建议定期「备份 JSON」，更换手机时用「从备份恢复」导入。',
  'settings.recognition': '识别',
  'settings.debug': '显示识别过程', 'settings.debugDesc': '在确认页显示二值化图像与数字框，用于排查识别错误',
  'settings.recogNote': '识别在手机本地完成（七段数码管识别算法），无需联网。识别后请务必核对数值；识别不准时可「框选屏幕」只保留液晶屏区域后重新识别。',
  'settings.levels': '关于分级',
  'settings.levelsOffice': '诊室血压：正常 <120/80；正常高值 120–139/80–89；1级 140–159/90–99；2级 160–179/100–109；3级 ≥180/110 mmHg。',
  'settings.levelsHome': '家庭自测血压 ≥135/85 mmHg 即提示血压升高。本应用仅用于记录，不构成医疗建议，请遵医嘱。',
  'settings.about': '关于', 'settings.version': '版本', 'settings.updated': '更新于 {date}',
  'settings.source': '源代码', 'settings.license': '开源协议 GNU AGPL-3.0',
  'settings.saved': '已保存设置',

  'csv.date': '日期', 'csv.time': '时间', 'csv.sys': '收缩压(mmHg)', 'csv.dia': '舒张压(mmHg)', 'csv.pulse': '脉搏(次/分)',
  'csv.level': '分级', 'csv.note': '备注', 'csv.source': '来源', 'csv.manual': '手动',
  'file.csv': '血压记录_{date}.csv', 'file.json': '血压日记备份_{date}.json', 'file.labels': '血压日记识别标注_{date}.json',
  'import.badFormat': '格式不正确', 'import.none': '没有可导入的记录',
  'import.confirm': '将导入 {n} 条记录（相同 ID 的记录会被覆盖），继续吗？',
  'import.done': '已导入 {n} 条记录', 'import.failed': '导入失败：{msg}',
  noData: '暂无数据',
  'clear.confirm1': '确定要永久删除全部 {n} 条记录吗？此操作无法撤销，建议先备份。',
  'clear.confirm2': '再次确认：删除全部记录？', 'clear.done': '已清空',

  cancel: '取消', save: '保存', skip: '跳过', close: '关闭', saved: '已保存', deleted: '已删除',
  'sheet.recognizing': '识别中', 'sheet.recognizingN': '识别中 {i}/{n}',
  'sheet.loading': '正在本地识别读数…',
  'sheet.failTitle': '无法处理', 'sheet.skipNext': '跳过，下一张',
  'sheet.review': '确认读数', 'sheet.reviewN': '确认读数 {i}/{n}',
  'sheet.saveNext': '保存，下一张',
  'sheet.abandon': '放弃剩余照片的导入？',
  'review.ok': '已识别读数，请核对后保存。', 'review.pulseMissing': '脉搏未能可靠识别，请补充。',
  'review.fail': '未能可靠识别。可以手动填写，或点「框选屏幕」只框住液晶屏后重新识别。',
  'review.dup': '这张照片已在 {time} 保存过（{sys}/{dia}），保存将新增一条记录。',
  'review.check': '请核对',
  'review.rotate': '旋转', 'review.rotateAria': '旋转照片 90 度', 'review.rotating': '旋转中…',
  'review.crop': '框选屏幕重新识别', 'review.cropTip': '拖动方框只框住液晶屏，然后点「识别此区域」',
  'review.cropRun': '识别此区域', 'review.autoRotated': '已自动旋转 {deg}°',
  'review.reRecognized': '已重新识别', 'review.stillFail': '仍未能可靠识别，请手动填写',
  'review.photoAlt': '血压计照片',
  'form.time': '测量时间', 'form.note': '备注', 'form.notePh': '可选，如：晨起、服药后',
  'ts.exif': '已使用照片拍摄时间', 'ts.exifEdit': '来自照片拍摄时间',
  'ts.camera': '应用内相机拍摄时间',
  'cam.title': '拍摄血压计', 'cam.hint': '让血压计屏幕位于框内，保持稳定、避免反光',
  'cam.album': '相册', 'cam.albumLong': '从相册选择', 'cam.shutter': '拍照', 'cam.system': '打开系统相机',
  'cam.denied': '无法使用相机。请在 iPhone「设置 → Safari → 相机」中允许访问后重试，或使用下面的方式。',
  'cam.unavailable': '当前浏览器无法使用网页相机，可以使用系统相机拍照，或从相册选择照片。',
  'cam.deniedAndroid': '无法使用相机。请点浏览器地址栏左侧的图标 →「权限」允许相机；若已添加到桌面，也可在系统「设置 → 应用 → 浏览器（如 Chrome）→ 权限」中允许相机后重试，或使用下面的方式。',
  'cam.deniedOther': '无法使用相机。请在浏览器的网站设置中允许本站使用相机后重试，或使用下面的方式。',
  'ts.file': '未读到拍摄时间，已使用文件时间，请核对',
  'ts.now': '未读到拍摄时间，已使用当前时间，请核对',
  'edit.new': '手动录入', 'edit.edit': '编辑记录',
  'edit.recognized': '识别结果：{sys}/{dia}，脉搏 {pulse}',
  'edit.delete': '删除这条记录', 'edit.deleteConfirm': '删除这条记录？',
  'edit.photoAlt': '原始照片',
  'detail.title': '记录详情', 'detail.more': '更多操作', 'detail.edit': '编辑', 'detail.delete': '删除',
  'detail.time': '测量时间', 'detail.source': '来源', 'detail.note': '备注', 'detail.recognized': '识别结果',
  'detail.corrected': '已修正',
  'settings.exportLabels': '导出识别标注数据',
  'settings.labelsStat': '{n} 条拍照记录，其中 {k} 条人工修正过',
  'settings.labelsNote': '保存时如果改过识别出的数值，会同时保留原始识别结果和修正后的值（以及一张较清晰的照片）。定期导出标注数据，可用来改进识别准确率。',
  'labels.none': '还没有拍照识别的记录',
  'detail.pulse': '脉搏', 'detail.level': '分级',
  chips: ['晨起', '睡前', '服药前', '服药后', '运动后', '饭后'],
  noteSep: '，',

  'err.required': '请填写收缩压和舒张压',
  'err.sysRange': '收缩压应在 50–300 mmHg 之间',
  'err.diaRange': '舒张压应在 20–200 mmHg 之间',
  'err.order': '收缩压应大于舒张压，请检查是否填反',
  'err.pulseRange': '脉搏应在 20–250 次/分之间',
  'err.time': '请填写测量时间',
  'err.heic': '当前浏览器无法解码 HEIC 照片，请在 iPhone Safari 中使用，或先转换为 JPEG',
  'err.image': '无法读取这张图片',
  'err.rotate': '旋转失败',
  'err.db': '无法打开本地数据库', 'err.dbHint': '{msg}。请关闭无痕浏览模式后重试。',

  'debug.none': '未找到候选数字。耗时 {ms}ms',
  'debug.line': '区域 {rect}{rot} · 极性 {pol} · 斜切 {shear} · 字高 {D}px · 得分 {score} · 置信度 {conf} · 耗时 {ms}ms',
  'debug.rot': ' · 自动旋转 {deg}°', 'debug.dark': '深色字', 'debug.light': '亮色字', 'debug.steps': '各步骤',

  'med.today': '今日用药', 'med.backfill': '补记', 'med.take': '服用', 'med.taken': '已服', 'med.skipped': '已跳过', 'med.notLogged': '未记录',
  'med.takenAt': '{time} 已服', 'med.lateLastNight': '昨晚',
  'med.logged': '已记录 {time} 服药',
  'med.section': '用药提醒', 'med.add': '添加药品', 'med.edit': '编辑药品', 'med.empty': '添加要吃的药和时间，在首页打卡，并在趋势里查看服药时间。',
  'med.name': '药名', 'med.namePh': '如：氨氯地平', 'med.amount': '剂量（可选）', 'med.amountPh': '如：5mg，1 片',
  'med.times': '每天服药时间', 'med.addTime': '添加时间', 'med.removeTime': '删除这个时间',
  'med.delete': '删除药品', 'med.deleteConfirm': '删除「{name}」？以前的服药记录会保留。系统日历里的提醒需要自己删除。',
  'med.dayTitle': '用药记录', 'med.prevDay': '前一天', 'med.nextDay': '后一天', 'med.dayEmpty': '这一天没有用药计划',
  'med.doseTitle': '服药记录', 'med.plan': '计划时间', 'med.status': '状态', 'med.actual': '实际服药时间', 'med.clear': '清除这次记录',
  'cal.title': '日历提醒', 'cal.row': '添加提醒到系统日历',
  'cal.none': '尚未添加', 'cal.done': '已导出：{times}', 'cal.changed': '提醒内容有变化，日历需要更新', 'cal.orphan': '已没有服药计划，请到系统日历删除旧提醒。删完点这里', 'cal.dismiss': '已经在系统日历里删除旧提醒了吗？',
  'cal.intro': '每个时间会生成一条每天重复、到点响铃的日程。关闭本应用后，由手机日历提醒你。',
  'cal.showNames': '在日程里显示药名', 'cal.showNamesDesc': '关闭时，锁屏上只显示「血压日记提醒」',
  'cal.add': '添加到日历', 'cal.share': '没有弹出日历？用分享菜单导出',
  'cal.note1': '在弹出的页面点「添加到日历」（或「添加全部」）才会生效；iPhone 上的 ✓ 只是关闭页面。用分享菜单时，可先存到「文件」，再打开它。',
  'cal.note2': '日历不知道你有没有吃药，打卡后到点仍会响。改了时间或显示的药名，要重新添加，并在日历里删除旧日程，否则新旧都会响。',
  'cal.eventTitle': '血压日记提醒', 'cal.eventMeds': '吃药：{names}', 'cal.file': '吃药提醒.ics',
  'trends.lane': '用药', 'trends.lastDose': '上次服药 {time}',
  'trends.doseChart': '服药时间', 'trends.doseTaken': '实际服药', 'trends.dosePlan': '计划 {times}',
  'trends.doseSum': '已服 {taken} 次 · 跳过 {skipped} 次 · 未记录 {missing} 次',
  'trends.doseNote': '未记录不等于漏服，可在首页「今日用药」里补记。',
  'trends.doseEmpty': '这段时间没有服药记录',
  'trends.doseTable': '服药明细', 'med.drug': '药品', 'med.actualShort': '实际',
  'import.confirmMeds': '将导入 {n} 条血压记录、{m} 种药品、{k} 条服药记录（相同 ID 的记录会被覆盖），继续吗？', 'import.doneAll': '已从备份恢复',
  'clear.confirmMeds': '确定要永久删除全部 {n} 条血压记录、{m} 种药品和 {k} 条服药记录吗？此操作无法撤销，建议先备份。系统日历里的提醒需要自己删除。',
  'err.medName': '请填写药名', 'err.medTime': '请至少填写一个服药时间', 'err.doseTime': '请填写实际服药时间',
  'err.doseFuture': '实际服药时间不能晚于现在', 'err.doseFar': '实际服药时间与计划时间相差不能超过 24 小时',

  today: '今天', yesterday: '昨天',
};

const en = {
  appName: 'BP Diary',
  appDesc: 'Snap a photo of your blood pressure monitor and the reading is recorded automatically. Data stays on this device.',
  'tab.home': 'Home', 'tab.history': 'Records', 'tab.trends': 'Trends', 'tab.settings': 'Settings',
  'title.home': 'BP Diary', 'title.history': 'All Records', 'title.trends': 'Trends', 'title.settings': 'Settings',
  'nav.label': 'Main navigation', 'nav.add': 'Take or choose a photo to scan',

  sys: 'Systolic', dia: 'Diastolic', pulse: 'Pulse', sysShort: 'SYS', diaShort: 'DIA',
  mmHg: 'mmHg', bpm: 'bpm', times: '', timesN: ({ n }) => `${n} ${n === 1 ? 'reading' : 'readings'}`,

  'level.low': 'Low', 'level.normal': 'Normal', 'level.elevated': 'High-normal',
  'level.h1': 'Grade 1 HTN', 'level.h2': 'Grade 2 HTN', 'level.h3': 'Grade 3 HTN',

  'home.installHint': 'In Safari, tap Share → Add to Home Screen to use it like an app and keep your data from being cleared.',
  'home.emptyTitle': 'Snap your monitor to start',
  'home.emptyDesc': 'Systolic, diastolic and pulse are read automatically, using the time the photo was taken.',
  'home.pick': 'Take / choose photo', 'home.manual': 'Enter manually',
  'home.tipsTitle': 'Photo tips',
  'home.tip1': 'Shoot the screen head-on so it fills at least half the frame',
  'home.tip2': 'Avoid glare and keep it in focus',
  'home.tip3': 'You can select several photos at once',
  'home.latest': 'Latest',
  'home.week': 'Last 7 days', 'home.weekEmpty': 'No readings in the last 7 days',
  'home.avgBp': 'Avg BP', 'home.avgPulse': 'Avg pulse', 'home.count': 'Readings',
  'home.recent': 'Recent', 'home.viewAll': 'View all',
  'home.scan': 'Scan photo', 'add.label': 'Add reading', 'add.album': 'Choose from Photos',

  'row.photo': 'From photo', 'row.manual': 'Manual entry',

  'history.emptyTitle': 'No records yet', 'history.emptyDesc': 'Tap the camera button below to scan a reading',

  'trends.range7': '7D', 'trends.range30': '30D', 'trends.range90': '90D', 'trends.rangeAll': 'All',
  'trends.emptyTitle': 'No data in this period', 'trends.emptyDesc': 'Trends appear after a few readings',
  'trends.bpChart': 'Blood pressure', 'trends.pulseChart': 'Pulse',
  'trends.ref': 'Home threshold 135/85',
  'trends.stats': 'Statistics',
  'trends.sysRange': 'Systolic range', 'trends.diaRange': 'Diastolic range',
  'trends.morning': 'Morning avg', 'trends.morningHint': '4am–noon',
  'trends.evening': 'Evening avg', 'trends.eveningHint': 'after 6pm',
  'trends.overRate': '≥135/85',
  'trends.dist': 'Distribution by grade',
  'trends.distNote': 'Grades follow the Chinese hypertension guideline. For reference only, not medical advice.',
  'trends.table': 'Data table', 'trends.expand': 'Show', 'trends.collapse': 'Hide',
  'trends.time': 'Time',
  'chart.empty': 'No data', 'chart.aria': '{names} trend chart',

  'settings.language': 'Language', 'settings.langAuto': 'System',
  'settings.data': 'Data', 'settings.recordCount': ({ n }) => `${n} ${n === 1 ? 'record' : 'records'}`,
  'settings.localOnly': 'Everything is stored only in this browser and never uploaded',
  'settings.exportCsv': 'Export CSV', 'settings.backup': 'Back up JSON',
  'settings.restore': 'Restore backup', 'settings.clear': 'Delete all',
  'settings.install': 'Install & storage',
  'settings.storage': 'Storage',
  'settings.persisted': 'Persistent storage on', 'settings.standalone': 'Installed on Home Screen', 'settings.volatile': 'Regular web storage, may be cleared by the browser',
  'settings.installIOS': 'Open in Safari → tap Share → Add to Home Screen. Once installed it works offline, and Safari’s 7-day cleanup won’t delete your data.',
  'settings.installOther': 'Choose “Install app” or “Add to Home Screen” in your browser menu to use it offline.',
  'settings.backupTip': 'Back up to JSON regularly, and use “Restore backup” when you switch phones.',
  'settings.recognition': 'Recognition',
  'settings.debug': 'Show recognition details', 'settings.debugDesc': 'Shows the binarized image and digit boxes on the review screen, for troubleshooting',
  'settings.recogNote': 'Recognition runs entirely on your phone (seven-segment digit recognition), no internet needed. Always check the numbers; if a reading is off, use “Select screen” to frame just the LCD and try again.',
  'settings.levels': 'About the grades',
  'settings.levelsOffice': 'Office BP: normal <120/80; high-normal 120–139/80–89; grade 1 140–159/90–99; grade 2 160–179/100–109; grade 3 ≥180/110 mmHg.',
  'settings.levelsHome': 'Home readings ≥135/85 mmHg suggest raised blood pressure. This app is for record-keeping only and is not medical advice.',
  'settings.about': 'About', 'settings.version': 'Version', 'settings.updated': 'Updated {date}',
  'settings.source': 'Source code', 'settings.license': 'Open source under GNU AGPL-3.0',
  'settings.saved': 'Setting saved',

  'csv.date': 'Date', 'csv.time': 'Time', 'csv.sys': 'Systolic (mmHg)', 'csv.dia': 'Diastolic (mmHg)', 'csv.pulse': 'Pulse (bpm)',
  'csv.level': 'Grade', 'csv.note': 'Note', 'csv.source': 'Source', 'csv.manual': 'Manual',
  'file.csv': 'bp-records_{date}.csv', 'file.json': 'bp-diary-backup_{date}.json', 'file.labels': 'bp-diary-labels_{date}.json',
  'import.badFormat': 'Unrecognized file format', 'import.none': 'No records to import',
  'import.confirm': 'Import {n} records? Records with the same ID will be overwritten.',
  'import.done': 'Imported {n} records', 'import.failed': 'Import failed: {msg}',
  noData: 'No data yet',
  'clear.confirm1': 'Permanently delete all {n} records? This can’t be undone — consider backing up first.',
  'clear.confirm2': 'Are you sure? Delete all records?', 'clear.done': 'All records deleted',

  cancel: 'Cancel', save: 'Save', skip: 'Skip', close: 'Close', saved: 'Saved', deleted: 'Deleted',
  'sheet.recognizing': 'Scanning', 'sheet.recognizingN': 'Scanning {i}/{n}',
  'sheet.loading': 'Reading the display on your device…',
  'sheet.failTitle': 'Can’t process', 'sheet.skipNext': 'Skip to next',
  'sheet.review': 'Review', 'sheet.reviewN': 'Review {i}/{n}',
  'sheet.saveNext': 'Save & next',
  'sheet.abandon': 'Discard the remaining photos?',
  'review.ok': 'Reading found — please check before saving.', 'review.pulseMissing': 'Pulse couldn’t be read reliably; please fill it in.',
  'review.fail': 'Couldn’t read this reliably. Enter the numbers yourself, or tap “Select screen” to frame just the LCD and try again.',
  'review.dup': 'This photo was already saved on {time} ({sys}/{dia}). Saving will add another record.',
  'review.check': 'Check',
  'review.rotate': 'Rotate', 'review.rotateAria': 'Rotate photo 90°', 'review.rotating': 'Rotating…',
  'review.crop': 'Select screen & rescan', 'review.cropTip': 'Drag the box around just the LCD, then tap “Scan this area”',
  'review.cropRun': 'Scan this area', 'review.autoRotated': 'Auto-rotated {deg}°',
  'review.reRecognized': 'Rescanned', 'review.stillFail': 'Still couldn’t read it — please enter it manually',
  'review.photoAlt': 'Photo of blood pressure monitor',
  'form.time': 'Measured at', 'form.note': 'Note', 'form.notePh': 'Optional, e.g. morning, after meds',
  'ts.exif': 'Using the time the photo was taken', 'ts.exifEdit': 'From photo capture time',
  'ts.camera': 'Taken with the in-app camera',
  'cam.title': 'Photograph the monitor', 'cam.hint': 'Fit the monitor screen in the frame, hold steady, avoid glare',
  'cam.album': 'Photos', 'cam.albumLong': 'Choose from Photos', 'cam.shutter': 'Take photo', 'cam.system': 'Open system camera',
  'cam.denied': 'Camera access is blocked. Allow it in iPhone Settings → Safari → Camera and try again, or use an option below.',
  'cam.unavailable': 'This browser can’t use the web camera. Use the system camera or choose a photo from your library.',
  'cam.deniedAndroid': 'Camera access is blocked. Tap the icon left of the address bar → Permissions and allow Camera. If installed to the home screen, you can also allow it in Settings → Apps → your browser (e.g. Chrome) → Permissions. Or use an option below.',
  'cam.deniedOther': 'Camera access is blocked. Allow this site to use the camera in your browser’s site settings and try again, or use an option below.',
  'ts.file': 'No capture time found — using the file time, please check',
  'ts.now': 'No capture time found — using the current time, please check',
  'edit.new': 'New reading', 'edit.edit': 'Edit reading',
  'edit.recognized': 'Scanned: {sys}/{dia}, pulse {pulse}',
  'edit.delete': 'Delete this record', 'edit.deleteConfirm': 'Delete this record?',
  'edit.photoAlt': 'Original photo',
  'detail.title': 'Reading', 'detail.more': 'More actions', 'detail.edit': 'Edit', 'detail.delete': 'Delete',
  'detail.time': 'Measured at', 'detail.source': 'Source', 'detail.note': 'Note', 'detail.recognized': 'Scanned as',
  'detail.corrected': 'Corrected',
  'settings.exportLabels': 'Export recognition labels',
  'settings.labelsStat': ({ n, k }) => `${n} scanned ${n === 1 ? 'record' : 'records'}, ${k} corrected by hand`,
  'settings.labelsNote': 'If you change a scanned value before saving, both the original scan and your corrected value are kept (plus a sharper copy of the photo). Export the labels from time to time to help improve recognition accuracy.',
  'labels.none': 'No scanned records yet',
  'detail.pulse': 'Pulse', 'detail.level': 'Level',
  chips: ['Morning', 'Bedtime', 'Before meds', 'After meds', 'After exercise', 'After meal'],
  noteSep: ', ',

  'err.required': 'Enter both systolic and diastolic',
  'err.sysRange': 'Systolic should be 50–300 mmHg',
  'err.diaRange': 'Diastolic should be 20–200 mmHg',
  'err.order': 'Systolic should be higher than diastolic — are they swapped?',
  'err.pulseRange': 'Pulse should be 20–250 bpm',
  'err.time': 'Enter the measurement time',
  'err.heic': 'This browser can’t decode HEIC photos. Use Safari on iPhone, or convert to JPEG first.',
  'err.image': 'Can’t read this image',
  'err.rotate': 'Rotation failed',
  'err.db': 'Can’t open local storage', 'err.dbHint': '{msg}. Turn off private browsing and try again.',

  'debug.none': 'No candidate digits found. {ms}ms',
  'debug.line': 'Region {rect}{rot} · polarity {pol} · shear {shear} · digit {D}px · score {score} · confidence {conf} · {ms}ms',
  'debug.rot': ' · auto-rotated {deg}°', 'debug.dark': 'dark', 'debug.light': 'light', 'debug.steps': 'Steps',

  'med.today': 'Today’s meds', 'med.backfill': 'Past days', 'med.take': 'Take', 'med.taken': 'Taken', 'med.skipped': 'Skipped', 'med.notLogged': 'Not logged',
  'med.takenAt': 'Taken {time}', 'med.lateLastNight': 'Last night',
  'med.logged': 'Logged at {time}',
  'med.section': 'Medication reminders', 'med.add': 'Add medication', 'med.edit': 'Edit medication', 'med.empty': 'Add what you take and when. Check doses off on Home and see the times in Trends.',
  'med.name': 'Name', 'med.namePh': 'e.g. Amlodipine', 'med.amount': 'Dose (optional)', 'med.amountPh': 'e.g. 5 mg, 1 tablet',
  'med.times': 'Daily times', 'med.addTime': 'Add time', 'med.removeTime': 'Remove this time',
  'med.delete': 'Delete medication', 'med.deleteConfirm': 'Delete “{name}”? Past doses are kept. Reminders in your calendar must be removed there.',
  'med.dayTitle': 'Medication log', 'med.prevDay': 'Previous day', 'med.nextDay': 'Next day', 'med.dayEmpty': 'Nothing planned for this day',
  'med.doseTitle': 'Dose', 'med.plan': 'Planned', 'med.status': 'Status', 'med.actual': 'Time taken', 'med.clear': 'Clear this entry',
  'cal.title': 'Calendar reminders', 'cal.row': 'Add reminders to calendar',
  'cal.none': 'Not added yet', 'cal.done': 'Exported: {times}', 'cal.changed': 'Reminders changed — update your calendar', 'cal.orphan': 'No plan left — delete the old reminders in your calendar, then tap here', 'cal.dismiss': 'Have you deleted the old reminders in your calendar?',
  'cal.intro': 'Each time becomes a daily event with an alert. Your phone’s calendar reminds you even when this app is closed.',
  'cal.showNames': 'Show medication names', 'cal.showNamesDesc': 'When off, the lock screen only shows “BP Diary reminder”',
  'cal.add': 'Add to calendar', 'cal.share': 'Calendar didn’t open? Use the share menu',
  'cal.note1': 'Tap “Add to Calendar” (or “Add All”) on the page that opens — on iPhone, ✓ only closes it. From the share menu, you can save to Files and open it from there.',
  'cal.note2': 'The calendar can’t tell whether you took your dose, so it still alerts after you check it off. If you change times or the names shown, add them again and delete the old events, or both will alert.',
  'cal.eventTitle': 'BP Diary reminder', 'cal.eventMeds': 'Take: {names}', 'cal.file': 'medication-reminders.ics',
  'trends.lane': 'Meds', 'trends.lastDose': 'Last dose {time}',
  'trends.doseChart': 'Dose times', 'trends.doseTaken': 'Taken', 'trends.dosePlan': 'Planned {times}',
  'trends.doseSum': 'Taken {taken} · Skipped {skipped} · Not logged {missing}',
  'trends.doseNote': 'Not logged doesn’t mean missed. You can fill in past days from the medication card on Home.',
  'trends.doseEmpty': 'No doses logged in this period',
  'trends.doseTable': 'Dose log', 'med.drug': 'Medication', 'med.actualShort': 'Taken',
  'import.confirmMeds': 'Import {n} readings, {m} medications and {k} doses? Records with the same ID will be overwritten.', 'import.doneAll': 'Backup restored',
  'clear.confirmMeds': 'Permanently delete all {n} readings, {m} medications and {k} doses? This can’t be undone — consider backing up first. Calendar reminders must be removed in your calendar.',
  'err.medName': 'Enter the medication name', 'err.medTime': 'Add at least one time', 'err.doseTime': 'Enter the time taken',
  'err.doseFuture': 'Time taken can’t be in the future', 'err.doseFar': 'Time taken must be within 24 hours of the planned time',

  today: 'Today', yesterday: 'Yesterday',
};

const DICTS = { zh, en };

export function getLangPref() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || 'auto'; } catch { return 'auto'; }
}

function resolve(pref) {
  if (pref === 'zh' || pref === 'en') return pref;
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language || 'zh'];
  return /^zh/i.test(langs[0]) ? 'zh' : 'en';
}

export let lang = resolve(getLangPref());

export function setLangPref(pref) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(pref)); } catch {}
  lang = resolve(pref);
  applyDocument();
}

export const locale = () => (lang === 'zh' ? 'zh-CN' : 'en-US');

/** 取文案；缺失时回退到中文，再回退到 key 本身 */
export function t(key, vars = {}) {
  let s = DICTS[lang][key] ?? zh[key] ?? key;
  if (typeof s === 'function') return s(vars);
  if (typeof s !== 'string') return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

/** 更新 <html lang>、标题与静态 DOM 中带 data-i18n / data-i18n-aria 的元素 */
export function applyDocument() {
  document.documentElement.lang = locale();
  document.title = t('appName');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('appDesc'));
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
}
