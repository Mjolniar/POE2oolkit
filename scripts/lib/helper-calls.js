'use strict';
// The clipboard helper scripts/clipwatch.ps1 with made calls to Windows, for the tests: no key is read or sent, no window is looked at.
//   block(src)               the text of its compiled block
//   fakeCalls(text, bodies)  { text, real }: each DllImport of the text has a made body, those in bodies or a neutral one. real: the names of calls
//                            that have none
const NEUTRAL = { GetForegroundWindow: '{ return System.IntPtr.Zero; }', GetWindowText: '{ return 0; }', GetClipboardSequenceNumber: '{ return 1; }', GetAsyncKeyState: '{ return 0; }', MapVirtualKey: '{ return 0; }',
  keybd_event: '{ System.Console.Out.WriteLine("key sent"); }', RegisterHotKey: '{ return false; }', UnregisterHotKey: '{ return true; }', SystemParametersInfo: '{ pvParam = 1; return true; }', PeekMessage: '{ lpMsg = new MSG(); return false; }',
  FindWindowEx: '{ return System.IntPtr.Zero; }', GetWindowThreadProcessId: '{ processId = 0; return 0; }', IsWindowVisible: '{ return false; }', GetWindowRect: '{ rect = new RECT(); return false; }', GetWindowLong: '{ return 0; }',
  GetCursorPos: '{ point = new POINT(); return false; }', WindowFromPoint: '{ return System.IntPtr.Zero; }', GetAncestor: '{ return System.IntPtr.Zero; }', GetSystemMetrics: '{ return 0; }', SetThreadDpiAwarenessContext: '{ return new System.IntPtr(1); }',
  MsgWaitForMultipleObjectsEx: '{ System.Threading.Thread.Sleep((int)ms); return 0x102; }', SetForegroundWindow: '{ return false; }', K32EnumProcesses: '{ used = 4; ids[0] = 4; return true; }', OpenProcess: '{ return System.IntPtr.Zero; }', QueryFullProcessImageName: '{ return false; }', CloseHandle: '{ return true; }' };
const block = (src) => (/-MemberDefinition @'\n([\s\S]*?)\n'@/.exec(src) || ['', ''])[1];
function fakeCalls(text, bodies) {
  const all = Object.assign({}, NEUTRAL, bodies), real = [];
  const out = text.replace(/\[DllImport[^\]]*\] ((?:public )?static) extern ([^\n]*?\b(\w+)\([^\n]*\));/g, (was, st, sig, name) => { if (all[name]) return st + ' ' + sig + ' ' + all[name]; real.push(name); return was; });
  return { text: out, real };
}
module.exports = { block, fakeCalls };
