// Keys are authored UI labels. Only static markup and explicit application
// messages are translated. User text, v1 payloads and device names stay intact.
const english = {
  'LAN 直接接続': 'Direct LAN',
  'LAN 内で映像・音声と操作を直接送受信します。Room Key は設定された場合のみ入力します。': 'Use direct video, audio and control on this LAN. Enter a room key only if configured.',
  'LAN に接続できません（{code}）': 'LAN connection failed ({code})',
  'Ready で MiracleHuman のウィンドウだけを映像として配信します。カメラ・マイク・システム音声は使用しません。': 'Ready shares only the MiracleHuman window. No camera, microphone or system audio is captured.',
  'MiracleHuman のウィンドウを確認できません。配布版を表示してランチャーから再起動してください。': 'Cannot verify the MiracleHuman window. Show the player and restart the launcher.',
  '強制退出しました。': 'You have been signed out remotely.',
  '送信カメラはありません。': 'No outgoing cameras.',
  '外部画面': 'External page',
  '接続設定を変更': 'Change connection settings',
  '通話を維持して適用': 'Apply without leaving',
  '影分身 | Ninjutsu': 'Kagebunshin | Ninjutsu',
  '影分身 | Ninjutsu Local': 'Kagebunshin | Ninjutsu Local',
  '画面ロック': 'Lock screen',
  '影分身': 'Kagebunshin',
  '操作': 'Controls',
  'ローカル確認': 'Local preview',
  '通信モニター': 'Traffic monitor',
  'ドラッグまたは矢印キーで移動': 'Drag or use the arrow keys to move',
  '追加の操作要求': 'New control request',
  '{peer} から約10秒間応答がないため、要求を取り下げました。': 'Requests from {peer} were withdrawn after about 10 seconds without a response.',
  '未送信の回答': 'Unsent responses',
  '制御WebSocketが切断されています。': 'The control WebSocket is disconnected.',
  '制御WebSocketの切断で中継に失敗しました。': 'The control WebSocket was disconnected when forwarding failed.',
  '接続を確認しました。自動で再送されません。': 'Connected. The response will not be resent automatically.',
  '制御WebSocketに送信できませんでした。': 'Could not send to the control WebSocket.',
  '中継結果を確認できませんでした。': 'Could not confirm forwarding.',
  '要求が無効または処理済みのため、再送できません。': 'This request is no longer valid or has already been handled.',
  '再送': 'Retry',
  '破棄': 'Discard',
  'キャンセルの送信': 'Send cancellation',
  '接続を確認中': 'Checking connection',
  '次の要求が {n} 件あります。': '{n} more requests waiting.',
  '{peer} から要求が届きました。待機中 {n} 件。': 'New request from {peer}. Waiting: {n}.',
  'キャンセル（残り {n} 秒）': 'Cancel ({n}s left)',
  '最終送信・実機状態未確認': 'Last sent · Robot status unconfirmed',
  '混在': 'Mixed',
  '半自律': 'Semi-auto',
  '感情指定': 'Custom emotion',
  '未送信': 'Not sent',
  '操作設定': 'Robot controls',
  '録画・配信': 'Recording and streaming',
  '録画中': 'Recording',
  '録画できる映像・音声がありません。': 'No media available to record.',
  '運転モード': 'Driving mode',
  '地図': 'Map',
  '平面図を開く': 'Open floor plan',
  '全体表示': 'Fit',
  '縮小': 'Zoom out',
  'このPCの平面図を開いてください。画像は送信されません。': 'Open a local floor plan. The image stays on this device.',
  '平面図を読み込めません。PNG、JPEG、WebP、BMP を選択してください。': 'Cannot open the floor plan. Choose a PNG, JPEG, WebP or BMP file.',
  '音声': 'Audio',
  '中継中': 'Forwarding',
  '送信方向': 'Upload',
  '受信方向': 'Download',
  '直接': 'Direct',
  '経路未確認': 'Route unknown',
  '損失': 'Loss',
  '共有画面を操作': 'Control shared screen',
  '共有映像': 'Shared screen',
  'TURN 許可': 'TURN allowed',
  'TURN 不許可': 'TURN disabled',
  '送信枠 {used}/{limit}': 'Streams {used}/{limit}',
  'SFU 共通上り': 'Shared SFU upload',
  '統計を取得中…': 'Waiting for statistics…',
  '接続中の相手がいません。': 'No peers connected.',
  '通信量は現在の映像・音声・データの累計。損失は RTP の累計。— は未取得。': 'Totals for active media and data. Loss is cumulative for RTP. — means unavailable.',
  'SFU の値はこの端末とサーバー間です。': 'SFU statistics cover the link between this device and the server.',
  '退出': 'Leave',
  '映像操作': 'Video control',
  '手形': 'Hand pose',
  '表情': 'Expression',
  '自動': 'Automatic',
  'ポジティブ': 'Positive',
  'ネガティブ': 'Negative',
  '画面共有': 'Share screen',
  '発話・運転モード・Option の送信先': 'Recipient for speech, driving mode and options',
  '手動': 'Manual',
  '自律': 'Autonomous',
  'Setup で利用する端末を設定してください。': 'Configure this device in Setup.',
  'Contact を開く': 'Open contacts',
  '録画開始': 'Start recording',
  '映像の対象': 'Video target',
  '対象映像': 'Target video',
  '模擬要求': 'Simulate request',
  '模擬映像': 'Simulated video',
  'メイン映像': 'Main videos',
  'メインとサブの境界': 'Resize main and secondary panes',
  'サブ映像': 'Secondary videos',
  'クリア': 'Clear',
  'テスト音を送る': 'Send test tone',
  '入室後に受理した相手からの本文と、制御 WebSocket に送信した件数です。実機での受理は確認できません。': 'Counts received messages and forwards to the control WebSocket since joining. These do not confirm delivery to the robot.',
  '影分身   /   NINJUTSU': 'KAGEBUNSHIN / NINJUTSU',
  '表示言語': 'Language',
  '接続方法': 'Connection type',
  'Remote user ID を指定して模擬端末と接続できます。外部には送信しません。': 'Enter a remote user ID to connect to a simulated peer. Nothing leaves this PC.',
  'ユーザー設定': 'User settings',
  '操作者またはロボットの ID': 'Operator or robot ID',
  'ルーム ID': 'Room ID',
  '複数の場合は ; 区切り': 'Separate multiple IDs with semicolons',
  '認証情報を表示': 'Show credentials',
  '機器設定': 'Devices',
  '機器一覧を取得すると、この PC 内でカメラをプレビューします。': 'Get devices opens local camera previews on this PC.',
  'テスト映像と音声を': 'Send test video and audio to',
  'に送信する': '',
  '選択したカメラとマイクを使う': 'Use selected cameras and microphone',
  'カメラ・マイクの許可を求めて機器名を取得': 'Request camera and microphone access to show device names',
  'Mic delay（秒）': 'Microphone delay (seconds)',
  'マイクテスト': 'Test microphone',
  'スピーカーテスト': 'Test speaker',
  'マイク入力': 'Microphone level',
  'マイクの音声処理': 'Microphone processing',
  '録画用の音量': 'Recording volume',
  'なし': 'None',
  'システム': 'System',
  'ブラウザ': 'Browser',
  '適用': 'Apply',
  'マイク設定を適用しました。': 'Microphone settings applied.',
  'マイクを変更できませんでした。': 'Could not change microphone settings.',
  'エコー抑制': 'Echo cancellation',
  'ノイズ抑制': 'Noise suppression',
  '自動ゲイン': 'Automatic gain',
  'マイク ON': 'Microphone on',
  '要求を表示': 'Show requests',
  'ローカル配信を有効にする': 'Enable local streaming',
  'Settings ｜ TURN・WebSocket・外部画面': 'Settings | TURN, WebSockets and external page',
  'TURN中継を許可': 'Allow TURN relay',
  '接続時に適用します。直接接続に限定するには両端で P2P を選び、TURN をオフにします。': 'Applies on connection. For direct connections only, select P2P and turn off TURN on both ends.',
  '制御 WebSocket': 'Control WebSocket',
  '自動接続': 'Connect automatically',
  '配信 WebSocket': 'Streaming WebSocket',
  '配信のみ WebM / VP9 を指定する（旧 VP9 受信器用）': 'Use WebM / VP9 for streaming only (legacy VP9 receivers)',
  'ローカル開始ポート': 'First local port',
  '相手側開始ポート': 'First remote port',
  '外部画面 URL': 'External page URL',
  '外部画面を開く': 'Open external page',
  'ロボット用 BAT': 'Robot launcher',
  '汎用 BAT': 'General launcher',
  '戻る': 'Back',
  'ロック解除': 'Unlock screen',
  'タップして解除': 'Tap to unlock',
  'コントローラーは現在無効です。': 'Controller support is disabled.',
  '送信先': 'Recipient',
  '興味度': 'Interest',
  '感情の選択': 'Choose emotion',
  'うなずき': 'Nod',
  '挨拶': 'Greeting',
  'ボタンの設定ファイル': 'Button configuration file',
  '宛先': 'To',
  'メッセージ': 'Message',
  '音声はメイン画面で再生します。': 'Audio plays in the main window.',
  '画面を共有': 'Share screen',
  'ローカル確認では配信を開始しません。': 'Local preview does not start streaming.',
  '選択可能な行動はありません。': 'No actions available.',
  '映像設定': 'Video settings',
  '閉じる': 'Close',
  'マイク': 'Microphone',
  'カメラ': 'Camera',
  '共有音声': 'Shared audio',
  '自分': 'Me',
  'テスト映像': 'Test video',
  '録画番号': 'Recording index',
  '送信 ON': 'Send track',
  '送信の切替に失敗しました。': 'Could not change transmission.',
  'サブへ': 'Move to secondary',
  'メインへ': 'Move to main',
  '上へ': 'Move up',
  '下へ': 'Move down',
  '元に戻す': 'Restore',
  '拡大': 'Expand',
  '別窓': 'Pop out',
  '映像サイズ': 'Video size',
  '受信音量': 'Received audio level',
  '受信音を出す': 'Unmute',
  '受信音を消す': 'Mute',
  '再生機器': 'Audio output',
  '出力先を変更できませんでした。': 'Could not change audio output.',
  '画面共有がキャンセルされたか、開始できませんでした。': 'Screen sharing was canceled or could not start.',
  '共有停止': 'Stop sharing',
  '別窓を開けません。ブラウザの設定を確認してください。': 'Could not open a window. Check pop-up permissions.',
  '既定の機器': 'Default device',
  '音声を送らない': 'No microphone',
  '← 左へ': '← Move left',
  '右へ →': 'Move right →',
  'カメラの順序': 'Camera order',
  '機器一覧の取得が完了してから Ready を押してください。': 'Wait for the device list to load, then press Ready.',
  'プレビュー停止中': 'Preview off',
  'ドラッグしてカメラの順序を変更': 'Drag to reorder cameras',
  '映像を取得できません。権限と使用状況を確認してください。': 'Camera unavailable. Check permissions or other apps.',
  'カメラへのアクセスを許可して、機器一覧を再取得してください。': 'Allow camera access and select Get devices again.',
  '機器一覧を取得できません。ブラウザの権限と接続先を確認してください。': 'Could not list devices. Check browser permissions and the site address.',
  'カメラ {n} 台。映像をドラッグして順序を変更できます。': 'Cameras found: {n}. Drag a preview to change the order.',
  'テストするマイクを選択してください。': 'Select a microphone to test.',
  'テスト停止': 'Stop test',
  'マイクを取得できません。権限と機器を確認してください。': 'Microphone unavailable. Check permissions and the device.',
  'テスト音を再生できません。出力先を確認してください。': 'Could not play the test sound. Check the output device.',
  '群衆視線': 'Look at crowd',
  '自動視線制御ON': 'Automatic gaze on',
  '自動視線制御OFF': 'Automatic gaze off',
  '遠隔操作開始': 'Start remote control',
  '遠隔操作終了': 'End remote control',
  'ばいばい': 'Wave goodbye',
  'ばいばいして戻す': 'Wave goodbye and return',
  '興味度合い増加': 'Increase interest',
  '興味度合い減少': 'Decrease interest',
  '操作者': 'Operator',
  'ロボット': 'Robot',
  '2画面デバッグ': 'Two-window debug',
  'デバッグ': 'debug',
  '外部サービス未接続': 'Offline',
  'ローカル確認 ｜ 外部サービス未接続': 'Local preview | Offline',
  '{peer}の入室待ち': 'Waiting for {peer}',
  '{peer} と接続中': 'Connected to {peer}',
  '{peer} と未接続': 'Not connected to {peer}',
  '実機・{service} 未接続': 'Robot and {service} offline',
  'テスト 360p': 'Test 360p',
  '{peer} の入室待ち': 'Waiting for {peer}',
  '{peer} とデータ接続中': 'Data connected to {peer}',
  '受信トラック　映像 {video} ／ 音声 {audio}': 'Incoming tracks · Video {video} / Audio {audio}',
  '中継対象　{peers}（実機状態は未確認）': 'Forwarding for {peers} (robot status unknown)',
  '中継停止中': 'Forwarding off',
  '受信 {n} 件': 'Received {n}',
  '相手に Say を送ると、ここで通信内容を確認できます。': 'Send a message with Say to see the traffic here.',
  'WebSocket 送信 {n} 件': 'WebSocket sent {n}',
  '機器設定を保存できませんでした。': 'Could not save device settings.',
  'BAT の設定を読み込み中…': 'Loading launcher settings…',
  'BAT から再起動するか、認証情報を入力してください。': 'Restart from the BAT file or enter credentials.',
  'テスト音を送れませんでした。': 'Could not send the test tone.',
  '無効な起動設定を除外しました。入力値を確認してください。': 'Invalid startup settings were ignored. Check the values.',
  'URL の形式を確認してください。': 'Check the URL format.',
  '外部画面の URL を確認してください。': 'Check the external page URL.',
  '{service} 接続': 'Connect to {service}',
  '両側で Ready を押すと、実際の {service} に入室し、操作者から初回の Call を行います。': 'Press Ready in both windows to join {service}. The operator makes the first call automatically. ',
  'テスト映像・音声と実機器は切り替えられます。受信音声は最初ミュートです。': 'Choose test media or physical devices. Incoming audio starts muted.',
  '制御 WebSocket 自動接続 ON。': 'Control WebSocket auto-connect is on.',
  '同じ PC のもう一方の画面と操作データを交換します。{service}・制御 WebSocket は未接続です。': 'Exchange commands with the other window on this PC. {service} and the control WebSocket are offline.',
  'Ready で実際の Room に参加します。自動接続が ON の場合は制御 WebSocket も開始します。試験用の接続先を確認してください。': 'Ready joins a live room. If auto-connect is on, the control WebSocket will also connect. Verify the test destination.',
  '{service} 接続には Application ID と API Key が必要です。': 'An Application ID and API Key are required for {service}.',
  '2画面の User ID は別々にし、相手の ID を 1 つ指定してください。': 'Use different user IDs and specify one remote ID.',
  'User ID と Room ID を入力してください。User ID の * は全員宛ての予約値です。': 'Enter a user ID and room ID. The user ID * is reserved for broadcast.',
  '送信は制御データを含めて最大 {limit} 本です。現在の選択は {count} 本です。': 'Up to {limit} streams including control data. Your selection needs {count}.',
  '入室中…': 'Joining…',
  '開始できませんでした。機器の選択・権限、認証情報と通信環境を確認してください。': 'Could not start. Check devices, permissions, credentials and connectivity.',
  '退出して再接続': 'Leave and reconnect',
  '再接続すると現在の通話と配信を終了します。': 'Reconnecting ends the current call and streams.',
  '送信': 'Sent',
  '受信': 'Received',
  '人': 'Person',
  '名前': 'Name',
  '映像全体': 'Entire video',
  '未入室': 'Not in room',
  '同名': 'Duplicate name',
  '待機': 'Idle',
  '接続中': 'Connected',
  '一部成功': 'Partially connected',
  '購読中': 'Subscribing',
  '失敗': 'Failed',
  '削除': 'Remove',
  '未接続のため送信していません。': 'Not connected. Message not sent.',
  '送信済み・実機状態未確認': 'Sent · Robot status unknown',
  '送信していません': 'Not sent',
  '指示送信済み・実機状態未確認': 'Command sent · Robot status unknown',
  '送信未確認': 'Delivery unconfirmed',
  'ボタン定義を読み込めません。': 'Could not load the button definitions.',
  'ボタン定義を確認してください。元の設定を維持します。': 'Invalid button definitions. Existing settings retained.',
  '要求の形式を確認してください。': 'Check the request format.',
  '同じ送信元からの回答済み通知を特定できません。': 'Multiple responses from this sender match the same notification.',
  '回答の送信を確認できません。': 'Could not confirm the response.',
  'メディア公開の変更に失敗しました。': 'Could not update published media.',
  '処理を確認してください（{stage}）': 'Operation failed ({stage})',
  '送信先を選んでください。': 'Select a recipient.',
  'メインに相手なし': 'No peer in Main',
  '音声のみ': 'Sound only',
  '映像なし': 'No video',
  '送信できません。相手の映像または音声のみの枠を歯車からメインへ移動してください。': "Not sent. Use the gear on the peer’s video or sound-only tile to move it to Main.",
  '一部の相手に送信できませんでした。': 'Delivery to some peers failed.',
  'Enter で送信、Shift + Enter で改行': 'Enter to send, Shift + Enter for a new line',
  '送信先を選択': 'Select recipient',
  '全員宛て（broadcast）': 'Everyone (broadcast)',
  'Call で接続': 'Select Call to connect',
  'クリックして転送を確認': 'Click to verify forwarding',
  '映像操作 OFF': 'Video control off',
  '模擬受信器への転送': 'Forwarded to simulator',
  '{n} 件': '{n}',
  '配信中': 'Streaming',
  '配信用の映像と音声を確認してください。': 'Check video and audio for streaming.',
  '録画または配信の入力を確認してください。': 'Check recording or streaming inputs.',
  '保存準備中…': 'Preparing download…',
  '録画停止': 'Stop recording',
  '保存リンクを破棄': 'Discard download link',
  '保存できる録画がありません。': 'No recording to save.',
  '録画の保存に失敗しました。': 'Could not save recording.',
  '前回の保存リンクを破棄して録画しますか？': 'Discard previous download links and start recording?',
  '{name} の録画に失敗しました。': 'Recording failed for {name}.',
  '空きポートがありません。': 'No available port.',
  '配信接続が切れました。': 'Streaming disconnected.',
  '新しい映像を確認できず配信を停止しました。': 'Streaming stopped because no new frames arrived.',
  '映像配信が停止しました。': 'Video streaming stopped.',
  '送信待ちが上限に達したため配信を停止しました。': 'Streaming stopped because the send queue is full.',
  '配信データを送信できません。': 'Could not send streaming data.',
  'VP9 配信を開始できません。受信器とブラウザの対応を確認してください。': 'Cannot start VP9 streaming. Check receiver and browser support.',
  '配信の開始に失敗しました。': 'Could not start streaming.',
  '配信先への接続に失敗しました。': 'Could not connect to the receiver.',
  '映像または音声が変わったため、該当する配信を停止しました。': 'Media changed. Affected streams were stopped.',
  'Game controller | 影分身': 'Game controller | Kagebunshin',
  'Option | 影分身': 'Option | Kagebunshin',
  'Contact / Chat | 影分身': 'Contact / Chat | Kagebunshin',
  'Information | 影分身': 'Information | Kagebunshin',
  'Shared screen | 影分身': 'Shared screen | Kagebunshin',
  'Share screen | 影分身': 'Share screen | Kagebunshin',
  'Select behavior | 影分身': 'Select behavior | Kagebunshin',
}

const japanese = {
  'Contact / Chat': '連絡先 / チャット',
  'Device': '機器',
  'Option': 'オプション',
  'Screen': '画面',
  'Settings': '設定',
  'Information': '情報',
  'palm up': '手のひらを上に',
  'pointing': '指差し',
  'palm side': '手のひらを横に',
  'raise hand': '挙手',
  'Speech Text': '発話内容',
  'Start Streaming': '配信開始',
  'Stop Streaming': '配信停止',
  'Setup': '初期設定',
  'User ID': 'ユーザー ID',
  'Room ID': 'ルーム ID',
  'Remote user ID': '相手のユーザー ID',
  'get devices': '機器一覧を取得',
  'Microphone': 'マイク',
  'Speaker': 'スピーカー',
  'Camera resolution': 'カメラ解像度',
  'Game controller': 'コントローラー',
  'Gesture': 'ジェスチャー',
  'Optional commands': '追加コマンド',
  'Contact': '連絡先',
  'Chat': 'チャット',
  'Add user': 'ユーザーを追加',
  'All': '全員',
  'Send': '送信',
  'Cancel': 'キャンセル',
  'Shared screen': '共有画面',
  'Screen sharing': '画面共有',
  'Select behavior': '行動を選択',
  'Connect': '接続',
  'Disconnect': '切断',
  'Game controller | 影分身': 'コントローラー | 影分身',
  'Option | 影分身': 'オプション | 影分身',
  'Contact / Chat | 影分身': '連絡先 / チャット | 影分身',
  'Information | 影分身': '情報 | 影分身',
  'Shared screen | 影分身': '共有画面 | 影分身',
  'Share screen | 影分身': '画面共有 | 影分身',
  'Select behavior | 影分身': '行動を選択 | 影分身',
}

type Key = keyof typeof english | keyof typeof japanese
type Language = 'ja' | 'en'
const storageKey = 'ninjutsu:language'
const listeners = new Set<() => void>()
let language: Language = 'ja'

export function label(source: string) {
  const messages: Record<string, string> = language === 'en' ? english : japanese
  return Object.hasOwn(messages, source) ? messages[source]! : source
}

export function t(source: Key, values?: Record<string, string | number>) {
  const text = label(source)
  return values ? text.replace(/\{(\w+)\}/g, (match, name) => String(values[name] ?? match)) : text
}

export function onLanguage(render: () => void) {
  listeners.add(render)
  render()
  return () => listeners.delete(render)
}

// Keep the source of a transient UI message until it is cleared or replaced.
export function bindMessage(element: HTMLElement) {
  let message: Key | undefined
  let params: Record<string, string | number> | undefined
  const render = () => { element.textContent = message ? t(message, params) : '' }
  onLanguage(render)
  return (source?: Key, values?: typeof params) => {
    message = source
    params = values
    render()
  }
}

export function noticeText(notice: string | { stage: string } | { lostPeer: string }) {
  if (typeof notice === 'string') return label(notice)
  if ('lostPeer' in notice) return t('{peer} から約10秒間応答がないため、要求を取り下げました。', { peer: notice.lostPeer })
  return t('処理を確認してください（{stage}）', notice)
}

// Run once, before any runtime messages, device names or remote content exist.
export function bindLanguage() {
  try { if (localStorage.getItem(storageKey) === 'en') language = 'en' } catch { /* session only */ }
  const select = document.querySelector<HTMLSelectElement>('#language')
  const bindings: Array<() => void> = []
  const walker = document.createTreeWalker(document, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const original = node.data
    const key = original.trim()
    if (!Object.hasOwn(english, key) && !Object.hasOwn(japanese, key)) continue
    bindings.push(() => { node.data = original.replace(key, () => label(key)) })
  }
  for (const attribute of ['aria-label', 'title', 'placeholder', 'alt']) {
    for (const el of document.querySelectorAll('[' + attribute + ']')) {
      const key = el.getAttribute(attribute)!
      bindings.push(() => el.setAttribute(attribute, label(key)))
    }
  }
  onLanguage(() => {
    document.documentElement.lang = language
    if (select) select.value = language
    for (const update of bindings) update()
  })
  function change(value: string | null) {
    const next = value === 'en' ? 'en' : 'ja'
    if (language === next) return
    language = next
    for (const render of [...listeners]) render()
  }
  if (select) select.onchange = () => {
    change(select.value)
    try { localStorage.setItem(storageKey, language) } catch { /* session only */ }
  }
  window.addEventListener('storage', event => {
    if (event.key === storageKey) change(event.newValue)
  })
}
