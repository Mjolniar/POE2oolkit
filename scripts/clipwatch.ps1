# Clipboard change watcher for the overlay's price check. It runs while the price check is on.
# It writes "clip" on stdout each time the clipboard changes while the game window is in front, or within 2 seconds after. "clip c" and
# "clip d" name the key that was pressed with Ctrl before it, "clip" alone: no such press was seen. The gear page and a gear capture use it.
# C and D are looked at for this only while Ctrl is down and the game window is in front. Exiled Exchange 2 answers Ctrl+D with a press
# of C: a C within a quarter second after D counts as D.
# It writes "ctrl 1" when the Ctrl key goes down and "ctrl 0" when it is released. The price window stays while Ctrl is held.
# It reads the clipboard's change counter, the title of the front window and whether Ctrl is down.
# It reads no clipboard content.
# Price window: it writes "press 762 253 1798473779152 16" when the left mouse button goes down on the price window of the overlay: the place
# on the screen in physical pixels, the time of the look (ms since 1970) and the ms since the look before. Windows can drop a click there
# before the page gets it. The main process finds the button at that place.
#   The window: title -PriceTitle, process -ParentId, visible. The mouse button is read only while this window is the one under the pointer
#   and takes clicks (no WS_EX_TRANSPARENT). It does that on the button rows of a card. Everywhere else the click goes to the game and the
#   button is not read. While it is read, the helper looks twice as often. No click is sent and no hook is set.
#   The first look there only notes the state: the button can be held since a press in the game. After a pause of more than 0.2 seconds
#   between two looks the place of a press is not known: it is not written.
#   "press off": Windows refused a call. The mouse button is not read any more, everything else goes on.
# Copy key (-CopyKey, a virtual key code, 68 is D; 0 turns it off). The helper does what Exiled Exchange 2 does
# (its main/src/shortcuts/Shortcuts.ts, read 2026-12-25):
#   1. While the game window is in front and Exiled Exchange 2 is not running, Ctrl+key is registered as a Windows
#      hotkey. The game then does not receive that key press. In the game D moves the character and Ctrl+D is a skill key.
#   2. The press wakes the helper. It releases the key at once (key up), then presses C once. Ctrl is held by the user, so the game sees
#      Ctrl+C, its own key for copying the hovered item. One key press gives one copy. The game reads the state of D for walking, and the
#      state is down until the release, also for a hotkey. A key that stays held repeats: each repeat is released at once and gives no copy.
# While Exiled Exchange 2 runs it registers the hotkey first and makes the copy itself: the helper then waits 60 ms
# and presses nothing when the clipboard changed in that time. A press that Exiled Exchange 2 did not answer reached
# the game. The helper then makes the copy and registers the hotkey itself, when the game has been in front for a
# second. Registration fails while another program holds the key, so it takes nothing from Exiled Exchange 2. The
# hotkey is released when the game leaves the front.
# It writes "sent hot" or "sent poll" after a press, "miss ctrl" or "miss front"
# when a press was seen and no copy was sent, "skip repeat" when a press was read as the repeat of a held key, "hot 1" and "hot 0" when the hotkey is registered and released, and
# "hot take" when it is registered beside Exiled Exchange 2. No other input is sent.
# It writes "front 1" when the game window comes to the front and "front 0" when it leaves it, and one of the two at the start.
# A restart of the overlay after a file change waits for "front 0". It writes "other 1" when Exiled Exchange 2 runs and "other 0"
# when it does not, at the start and at each change. These lines come with and without the copy key.
# It ends when the overlay closes its end of stdin or the overlay process is gone.
# The line "back" on stdin: the game window gets the keyboard back. That is done only while a window of the overlay has it. It writes "back 1"
# when Windows did it and "back 0" when not.
# Load: the looks run in compiled code (Next in the block below), about 32 rounds a second. The script goes on only when a round has something for
# it. A call to Windows from the script itself costs about 0.05 ms, and there were 12 in a round: 17 ms of processor time a second.
param([string]$Title = 'Path of Exile 2', [int]$ParentId = 0, [int]$CopyKey = 0, [string]$PriceTitle = 'Price check')
$ErrorActionPreference = 'Stop'
Add-Type -Namespace OverlayClip -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(System.IntPtr hWnd, System.Text.StringBuilder text, int count);
[DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
[DllImport("user32.dll")] public static extern uint MapVirtualKey(uint uCode, uint uMapType);
[DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, System.UIntPtr dwExtraInfo);
[DllImport("user32.dll")] public static extern bool RegisterHotKey(System.IntPtr hWnd, int id, uint fsModifiers, uint vk);
[DllImport("user32.dll")] public static extern bool UnregisterHotKey(System.IntPtr hWnd, int id);
[DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint uiAction, uint uiParam, out int pvParam, uint fWinIni);
[StructLayout(LayoutKind.Sequential)] public struct MSG { public System.IntPtr hwnd; public uint message; public System.UIntPtr wParam; public System.IntPtr lParam; public uint time; public int x; public int y; }
[DllImport("user32.dll")] public static extern bool PeekMessage(out MSG lpMsg, System.IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax, uint wRemoveMsg);
[DllImport("user32.dll")] static extern uint MsgWaitForMultipleObjectsEx(uint count, System.IntPtr handles, uint ms, uint wakeMask, uint flags);
// Takes the waiting hotkey messages (WM_HOTKEY) of this thread off its queue and returns how many there were. HotTime: the time of the newest one, in ms.
public static uint HotTime = 0;
public static int DrainHotkeys() { MSG m; int n = 0; while (PeekMessage(out m, System.IntPtr.Zero, 0x0312, 0x0312, 1)) { n++; HotTime = m.time; } return n; }
[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern System.IntPtr FindWindowEx(System.IntPtr parent, System.IntPtr after, string className, string title);
[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(System.IntPtr hWnd, out uint processId);
[DllImport("user32.dll")] static extern bool IsWindowVisible(System.IntPtr hWnd);
[DllImport("user32.dll")] static extern bool GetWindowRect(System.IntPtr hWnd, out RECT rect);
[DllImport("user32.dll")] static extern int GetWindowLong(System.IntPtr hWnd, int index);
[DllImport("user32.dll")] static extern bool GetCursorPos(out POINT point);
[DllImport("user32.dll")] static extern System.IntPtr WindowFromPoint(POINT point);
[DllImport("user32.dll")] static extern System.IntPtr GetAncestor(System.IntPtr hWnd, uint flags);
[DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
[DllImport("user32.dll")] static extern System.IntPtr SetThreadDpiAwarenessContext(System.IntPtr context);
[DllImport("user32.dll")] static extern bool SetForegroundWindow(System.IntPtr hWnd);
[DllImport("kernel32.dll")] static extern bool K32EnumProcesses([Out] uint[] ids, int size, out int used);
[DllImport("kernel32.dll")] static extern System.IntPtr OpenProcess(uint access, bool inherit, uint processId);
[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(System.IntPtr process, uint flags, System.Text.StringBuilder name, ref int size);
[DllImport("kernel32.dll")] static extern bool CloseHandle(System.IntPtr handle);
static System.IntPtr priceWindow = System.IntPtr.Zero;
static bool leftDown = false, armed = false, noDpi = false;
static long lookAt = 0;
public static int PressX = 0, PressY = 0, PressGap = 0;
public static long PressAt = 0;
// Places in physical pixels on every monitor. Windows before 1607 has no such call: the places are those of the main monitor's scale.
static void UsePixels() {
  if (noDpi) return;
  try { if (SetThreadDpiAwarenessContext(new System.IntPtr(-4)) == System.IntPtr.Zero) SetThreadDpiAwarenessContext(new System.IntPtr(-3)); } catch (System.EntryPointNotFoundException) { noDpi = true; }
}
static System.IntPtr FindPriceWindow(uint processId, string title) {
  System.IntPtr h = System.IntPtr.Zero;
  for (int i = 0; i < 20; i++) {
    h = FindWindowEx(System.IntPtr.Zero, h, null, title);
    if (h == System.IntPtr.Zero) return h;
    uint owner;
    GetWindowThreadProcessId(h, out owner);
    if (owner == processId) return h;
  }
  return System.IntPtr.Zero;
}
// One look at the left mouse button. find: the window is looked up again. Returns
//   0  the price window is not on screen
//   1  a click at the pointer goes to another window. The button is not read
//   2  a click at the pointer goes to the price window
//   3  the same, and since the last look the button went down: PressX, PressY, PressAt, PressGap
// The low bit of GetAsyncKeyState tells of a press since the last call, also when the button is up again. At the first look on the window it
// can stand for a press made elsewhere, so that look only notes the state (armed).
public static int LookPress(uint processId, string title, bool find) {
  if (find) priceWindow = FindPriceWindow(processId, title);
  if (priceWindow == System.IntPtr.Zero || !IsWindowVisible(priceWindow)) { armed = false; return 0; }
  UsePixels();
  POINT p; RECT r;
  if ((GetWindowLong(priceWindow, -20) & 0x20) != 0 || !GetCursorPos(out p) || !GetWindowRect(priceWindow, out r) || p.X < r.Left || p.X >= r.Right || p.Y < r.Top || p.Y >= r.Bottom
    || GetAncestor(WindowFromPoint(p), 2) != priceWindow) { armed = false; return 1; }
  int key = GetAsyncKeyState(GetSystemMetrics(23) != 0 ? 2 : 1); // 23: the mouse buttons are swapped
  long now = System.DateTime.UtcNow.Ticks / 10000 - 62135596800000L, gap = now - lookAt;
  bool down = key < 0, press = armed && gap >= 0 && gap <= 200 && ((key & 1) != 0 || (down && !leftDown));
  leftDown = down;
  armed = true;
  lookAt = now;
  if (!press) return 2;
  PressX = p.X; PressY = p.Y; PressAt = now; PressGap = (int)gap;
  return 3;
}

// ---- the rounds. The script sets the first group before the first round.
public static string Title = "", PriceTitle = "";
public static int CopyKey = 0;
public static uint ParentId = 0;
public static System.Diagnostics.Process Parent = null;
public static System.IO.TextWriter Out = System.IO.TextWriter.Null;
public static bool Other = false;    // Exiled Exchange 2 is running
public static bool Take = false;     // Exiled Exchange 2 runs and left a press unanswered: the helper registers the hotkey
public static bool Reg = false;      // Ctrl + copy key is registered as a hotkey
public static bool Waiting = false;  // a copy key press waits for another tool's copy: each round goes to the script
public static bool Front = false;    // the game window is in front (looked at every 5 rounds)
public static long FrontAt = 0, FrontSince = long.MaxValue; // ms since 1970: when it was last seen in front, and since when without a break
public static long CAt = 0, DAt = 0; // the last press of C and of D with Ctrl down
public static uint Seq = 0;          // the clipboard's change counter at the last look
public static int RepeatDelay = 500, RepeatStep = 34; // the key repeat of the keyboard in ms: until the first repeat, and between two
public static bool KeyWent = false;  // the copy key went down since the last look, with Ctrl down
public static bool MouseOff = false; // Windows refused a call of the mouse look
static int tick = 0, mouse = 0, toldFront = -1, toldCtrl = -1;
static bool cDown = false, dDown = false, held = false, keyDown = false;
static System.IntPtr game = System.IntPtr.Zero;
static uint[] ids = new uint[4096];
static System.Collections.Generic.Dictionary<uint, bool> known = new System.Collections.Generic.Dictionary<uint, bool>(); // process number -> it is the other tool
const string TOOL = "Exiled Exchange 2.exe";
public const int INPUT = 1, GONE = 2, TOOLS = 4, HOTKEY = 8, COPY = 16, CLIP = 32;

public static long Now() { return System.DateTime.UtcNow.Ticks / 10000 - 62135596800000L; }
static void Say(string line) { Out.WriteLine(line); Out.Flush(); }
public static bool GameFront() {
  System.IntPtr h = GetForegroundWindow();
  System.Text.StringBuilder text = new System.Text.StringBuilder(256);
  GetWindowText(h, text, 256);
  if (!string.Equals(text.ToString(), Title, System.StringComparison.OrdinalIgnoreCase)) return false;
  game = h;
  return true;
}
// The keyboard goes back to the game window. This process was started by the overlay, so Windows allows it while a window of the overlay is in front.
public static bool GiveBack() {
  System.IntPtr h = GetForegroundWindow();
  uint owner = 0;
  if (h == System.IntPtr.Zero || game == System.IntPtr.Zero || ParentId == 0) return false;
  GetWindowThreadProcessId(h, out owner);
  return owner == ParentId && IsWindowVisible(game) && SetForegroundWindow(game);
}
// 1: the process is Exiled Exchange 2, 0: it is another one, -1: Windows does not tell.
static int IsTool(uint id) {
  System.IntPtr h = OpenProcess(0x1000, false, id);
  if (h == System.IntPtr.Zero) return -1;
  System.Text.StringBuilder name = new System.Text.StringBuilder(1024);
  int size = 1024;
  bool ok = QueryFullProcessImageName(h, 0, name, ref size);
  CloseHandle(h);
  return !ok ? -1 : name.ToString().EndsWith("\\" + TOOL, System.StringComparison.OrdinalIgnoreCase) ? 1 : 0;
}
// Exiled Exchange 2 can have started or ended since the last look. The list of process numbers costs 0.07 ms, and only new numbers are asked for
// their name. The script then reads all names, which costs 4.5 ms.
public static bool ToolsChanged() {
  int used;
  if (!K32EnumProcesses(ids, ids.Length * 4, out used)) return true;
  int n = used / 4;
  bool first = known.Count == 0, look = first;
  System.Collections.Generic.Dictionary<uint, bool> now = new System.Collections.Generic.Dictionary<uint, bool>(n);
  for (int i = 0; i < n; i++) {
    bool tool;
    if (!known.TryGetValue(ids[i], out tool)) { int k = IsTool(ids[i]); tool = k == 1; if (k != 0) look = true; }
    now[ids[i]] = tool;
  }
  foreach (System.Collections.Generic.KeyValuePair<uint, bool> p in known) if (p.Value && !now.ContainsKey(p.Key)) look = true;
  known = now;
  return look;
}
// One look at the left mouse button over the price window. Writes a press. Returns 2 or more while a click at the pointer goes to the window.
public static int LookMouse(bool find) {
  if (ParentId == 0 || MouseOff) return 0;
  int look;
  try { look = LookPress(ParentId, PriceTitle, find); }
  catch (System.Exception) { MouseOff = true; Say("press off"); return 0; }
  if (look == 3) Say("press " + PressX + " " + PressY + " " + PressAt + " " + PressGap);
  return look;
}
static void SendKey(int vk, bool up) { keybd_event((byte)vk, (byte)MapVirtualKey((uint)vk, 0), up ? 2u : 0u, System.UIntPtr.Zero); }
// C down and up. Ctrl is held by the user, so the game sees Ctrl+C. 30 ms: 10 ms was shorter than one game frame, 27 of 79 logged presses gave no copy.
static void TapC() { SendKey(0x43, false); System.Threading.Thread.Sleep(30); SendKey(0x43, true); }
public static void SendCopy(int vk) { SendKey(vk, true); TapC(); }
// A message of the hotkey: a press, or the repeat of a key that is still held. The key is released before anything else.
static uint lastHot = 0;
static bool anyHot = false, repeats = false;
static void Press() {
  if (DrainHotkeys() == 0) return;
  SendKey(CopyKey, true);
  uint gap = unchecked(HotTime - lastHot);
  bool again = anyHot && (repeats ? gap <= RepeatStep + 40 : gap + 40 >= RepeatDelay && gap <= RepeatDelay + 40);
  lastHot = HotTime; anyHot = true;
  if (again) { if (!repeats) Say("skip repeat"); repeats = true; return; }
  repeats = false;
  if (!GameFront()) { Say("miss front"); return; }
  if (GetAsyncKeyState(0x11) >= 0) { Say("miss ctrl"); return; }
  TapC();
  DAt = CAt = Now(); // the change of the clipboard comes from this press
  Say("sent hot");
}
// A pause between two rounds. A press of the hotkey ends it: the wait of Windows answers in under a millisecond, a sleep took up to 30.
static void Pause(int ms) {
  if (!Reg) { System.Threading.Thread.Sleep(ms); return; }
  if (MsgWaitForMultipleObjectsEx(0, System.IntPtr.Zero, (uint)ms, 0x0080, 4) == 0) Press();
}
// One round. Returns what the script has to do, 0 for nothing.
static int Round(System.Threading.Tasks.Task input) {
  int what = 0;
  if (input != null && input.IsCompleted) what |= INPUT;
  if (Parent != null && tick % 100 == 0 && Parent.HasExited) what |= GONE;
  if (tick % 5 == 0) {
    bool f = GameFront();
    if (f && !Front) FrontSince = Now();
    if (f) FrontAt = Now(); else { FrontSince = long.MaxValue; Take = false; }
    Front = f;
    if (toldFront != (f ? 1 : 0)) { toldFront = f ? 1 : 0; Say("front " + toldFront); }
  }
  if (tick % 50 == 0 && (ToolsChanged() || tick % 3000 == 0)) what |= TOOLS;
  bool c = GetAsyncKeyState(0x11) < 0;
  if (toldCtrl != (c ? 1 : 0)) { toldCtrl = c ? 1 : 0; Say("ctrl " + toldCtrl); }
  // A read of a key clears its low bit, which tells of a press since the last read. So each key is read once in a round. At the first look
  // after Ctrl went down the low bit can stand for an older press: only a key that is down counts then.
  int rawKey = CopyKey > 0 ? GetAsyncKeyState(CopyKey) : 0;
  if (Front && (c || held)) {
    int rawC = GetAsyncKeyState(0x43), rawD = CopyKey == 0x44 ? rawKey : GetAsyncKeyState(0x44);
    if ((rawC < 0 && !cDown) || (held && (rawC & 1) != 0)) CAt = Now();
    if ((rawD < 0 && !dDown) || (held && (rawD & 1) != 0)) DAt = Now();
    cDown = rawC < 0; dDown = rawD < 0;
  }
  else cDown = dDown = false;
  held = Front && c;
  uint seq = GetClipboardSequenceNumber();
  if (seq != Seq) { Seq = seq; what |= CLIP; }
  if (CopyKey > 0) {
    if (tick % 5 == 0 && (Front && (!Other || Take)) != Reg) what |= HOTKEY;
    if (Reg) Press();
    KeyWent = rawKey < 0 && !keyDown && c;
    keyDown = rawKey < 0;
    if (Waiting || (!Reg && KeyWent)) what |= COPY;
  }
  mouse = LookMouse(tick % 10 == 0); // the window is looked up about three times a second
  tick++;
  return what;
}
// Rounds until one has something for the script. A pause goes before each round but the first.
public static int Next(System.Threading.Tasks.Task input) {
  for (;;) {
    if (tick > 0) {
      if (mouse >= 2) { Pause(10); LookMouse(false); Pause(10); }
      else Pause(20);
    }
    int what = Round(input);
    if (what != 0) return what;
  }
}
'@
# A press waits for this process. Its rounds are short, so it runs before the work of other programs.
try { [System.Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'AboveNormal'; [System.Threading.Thread]::CurrentThread.Priority = 'Highest' } catch {}

function Test-Down([int]$vk) { return $N::GetAsyncKeyState($vk) -lt 0 }
# The presses without the hotkey (key state). After the helper releases the copy key, a key that is still held sends its first auto-repeat one keyboard delay
# after the press, and Windows reports it as a new press. One such event per copy is dropped. sentAt is up to 80 ms after the
# press, so the event comes up to 80 ms before the end of the delay. A press after that end is a new one.
function Test-Repeat {
  $gap = ([DateTime]::UtcNow - $script:sentAt).TotalMilliseconds
  if ($gap -ge $script:delayMs - 90 -and $gap -le $script:delayMs + 10) { $script:sentAt = [DateTime]::MinValue; return $true }
  return $false
}
# The key of the copy: "c", "d", or "" when no press was seen in the last 0.7 seconds.
function Get-CopyKey {
  $now = $N::Now()
  $isC = $now - $N::CAt -le 700
  $isD = $now - $N::DAt -le 700
  if ($isD -and (-not $isC -or $N::CAt - $N::DAt -le 250)) { return 'd' }
  if ($isC) { return 'c' }
  return ''
}
function Test-OtherTool { return [System.Diagnostics.Process]::GetProcessesByName('Exiled Exchange 2').Length -gt 0 }
function Say([string]$line) { $out.WriteLine($line); $out.Flush() }

$N = [OverlayClip.Native]
$N::Title = $Title; $N::PriceTitle = $PriceTitle; $N::CopyKey = $CopyKey; $N::ParentId = [uint32][Math]::Max(0, $ParentId)
if ($ParentId -gt 0) { try { $N::Parent = [System.Diagnostics.Process]::GetProcessById($ParentId) } catch { exit 0 } }
# The raw stream is read on a worker thread. Console.In would block this loop until a line arrives.
$stdin = [Console]::OpenStandardInput()
$buf = New-Object byte[] 64
$closed = $stdin.ReadAsync($buf, 0, $buf.Length)
$N::Out = $out = [Console]::Out
$N::Seq = $N::GetClipboardSequenceNumber()
$pendAt = $null     # a copy key press that waits for another tool's copy
$pendSeq = 0
$toldOther = -1     # the last "other" line: 1 or 0
$regFail = 0        # failed registrations in a row
$sentAt = [DateTime]::MinValue  # when the helper last pressed the copy
$delayMs = 500      # keyboard repeat delay
try { $d = 0; if ($N::SystemParametersInfo(0x16, 0, [ref]$d, 0)) { $delayMs = ($d + 1) * 250; $N::RepeatDelay = $delayMs } } catch {}
# The speed goes from 0 (2.5 repeats a second) to 31 (30 a second).
try { $d = 0; if ($N::SystemParametersInfo(0x0A, 0, [ref]$d, 0)) { $N::RepeatStep = [int](1000 / (2.5 + 27.5 * [Math]::Min(31, [Math]::Max(0, $d)) / 31)) } } catch {}
[void]$N::DrainHotkeys() # gives this thread its message queue
Say 'ready'
while ($true) {
  $what = $N::Next($closed)
  if ($what -band $N::INPUT) {
    if ($closed.IsFaulted -or $closed.IsCanceled -or $closed.Result -le 0) { break } # the overlay closed the pipe
    if ([Text.Encoding]::ASCII.GetString($buf, 0, $closed.Result) -match 'back') { Say "back $([int]$N::GiveBack())" }
    $closed = $stdin.ReadAsync($buf, 0, $buf.Length)
  }
  if ($what -band $N::GONE) { break }
  if ($what -band $N::TOOLS) {
    $n1 = -1
    try { $n1 = [int](Test-OtherTool); $N::Other = $n1 -eq 1 } catch { $N::Other = $false } # not known: no line
    if ($n1 -ge 0 -and $n1 -ne $toldOther) { $toldOther = $n1; Say "other $n1" }
  }
  if ($what -band $N::HOTKEY) {
    $want = $N::Front -and (-not $N::Other -or $N::Take)
    if ($want -and -not $N::Reg) {
      $N::Reg = $N::RegisterHotKey([IntPtr]::Zero, 1, 0x0002, [uint32]$CopyKey) # Ctrl. A repeat of the held key comes too: it has to be released
      if ($N::Reg) { $regFail = 0; Say $(if ($N::Other) { 'hot take' } else { 'hot 1' }) }
      elseif ($N::Other) { $N::Take = $false } # Exiled Exchange 2 holds the key
      else { $regFail++; if ($regFail -eq 20) { Say 'hot fail' } } # another program holds the key
    }
    elseif (-not $want -and $N::Reg) { [void]$N::UnregisterHotKey([IntPtr]::Zero, 1); $N::Reg = $false; Say 'hot 0' }
  }
  if ($what -band $N::COPY) {
    $press = $false
    if (-not $N::Reg -and $N::KeyWent -and -not (Test-Down 0x10) -and -not (Test-Down 0x12) -and $N::GameFront()) { $press = $true }
    if ($press) {
      if (Test-Repeat) { Say 'skip repeat' }
      else { $pendAt = [DateTime]::UtcNow; $pendSeq = $N::Seq }
    }
    if ($pendAt) {
      if ($N::Seq -ne $pendSeq) { $pendAt = $null } # another tool made the copy
      elseif ($N::Reg -or -not $N::Other -or ([DateTime]::UtcNow - $pendAt).TotalMilliseconds -ge 60) {
        $pendAt = $null
        $gameFront = $N::GameFront()
        if ((Test-Down 0x11) -and $gameFront) { $N::SendCopy($CopyKey); $sentAt = [DateTime]::UtcNow; Say 'sent poll' }
        else { Say $(if ($gameFront) { 'miss ctrl' } else { 'miss front' }) }
        # Exiled Exchange 2 runs and made no copy for this press: the press reached the game.
        if ($N::Other -and -not $N::Reg -and $gameFront -and $N::Now() - $N::FrontSince -ge 1000) { $N::Take = $true }
      }
    }
    $N::Waiting = $null -ne $pendAt
  }
  if (($what -band $N::CLIP) -and ($N::GameFront() -or $N::Now() - $N::FrontAt -lt 2000)) { Say "clip $(Get-CopyKey)".TrimEnd() }
}
if ($N::Reg) { [void]$N::UnregisterHotKey([IntPtr]::Zero, 1) }
