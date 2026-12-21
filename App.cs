// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("keyboardLab")]
[assembly: AssemblyProduct("keyboardLab")]
[assembly: AssemblyDescription("WASD movement and click timing analysis")]
[assembly: AssemblyVersion("2.2.2.0")]
[assembly: AssemblyFileVersion("2.2.2.0")]

namespace keyboardLab
{
    internal static class Program
    {
        internal static bool CheckDigital, CheckRog, CheckHfx;
        internal static string CheckFile {get{return CheckHfx?"verify-hfx":CheckRog?"verify-rog":CheckDigital?"verify-digital":"verify";}}
        internal static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
        static extern IntPtr LoadLibraryW(string path);

        [STAThread]
        static int Main(string[] args)
        {
            bool verify = args.Length == 1 && (args[0] == "--verify" || args[0] == "--verify-digital" || args[0] == "--verify-rog" || args[0]=="--verify-hfx");
            CheckHfx=verify && args[0]=="--verify-hfx";
            CheckRog=verify && args[0]=="--verify-rog";
            CheckDigital=verify && args[0]=="--verify-digital";
            try {
                AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs ev) {
                    string name = new AssemblyName(ev.Name).Name;
                    if (name == "Microsoft.Web.WebView2.Core" || name == "Microsoft.Web.WebView2.WinForms")
                        return Assembly.LoadFrom(Path.Combine(Root, "lib", name + ".dll"));
                    return null;
                };
                if (LoadLibraryW(Path.Combine(Root, "lib", "WebView2Loader.dll")) == IntPtr.Zero)
                    throw new FileNotFoundException("找不到 lib 文件夹内的 WebView2Loader.dll。请完整解压后再运行。");
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Run(verify);
                return Environment.ExitCode;
            } catch (Exception e) {
                if (verify) File.WriteAllText(Path.Combine(Root,Program.CheckFile+".txt"), e.ToString());
                else MessageBox.Show(e.Message, "keyboardLab 启动失败");
                return 1;
            }
        }

        [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
        static void Run(bool verify)
        {
            bool first;
            using (var m = new Mutex(true, verify ? "keyboardLab_Diagnostics" : "keyboardLab_Desktop", out first)) {
                if (!first) {
                    if (!verify) MessageBox.Show("keyboardLab 已打开，请在任务栏切换到原窗口。", "keyboardLab");
                    return;
                }
                Application.Run(new MainWindow(verify));
            }
        }
    }

    internal sealed class MainWindow : Form
    {
        readonly string Address;
        readonly WebView2 view = new WebView2();
        readonly byte[] document;
        readonly bool verify;
        int generation;
        int Generation { get { return Volatile.Read(ref generation); } }
        int finished;
        MouseInput mouse;
        volatile PlayRecorder recorder;
        long sessionOrigin;
        volatile bool minimized;
        readonly JavaScriptSerializer uiJson=new JavaScriptSerializer{MaxJsonLength=32000000};
        protected override void WndProc(ref Message m) {
            if (mouse!=null && m.Msg==0x00FF) mouse.ProcessMessage(ref m);
            base.WndProc(ref m);
        }
        void StopPlay(bool report) {
            var live=recorder;
            recorder=null;
            if(mouse!=null){mouse.Dispose();mouse=null;}
            Text="keyboardLab  ·  磁轴急停实验室";
            if(live!=null && report){
                var data=live.Finish(Stopwatch.GetTimestamp());
                int id=Generation;
                ThreadPool.QueueUserWorkItem(delegate {
                    try { Send(id,new JavaScriptSerializer{MaxJsonLength=32000000}.Serialize(data)); }
                    catch(Exception ex){Send(id,new JavaScriptSerializer().Serialize(new {type="playError",message=ex.Message}));}
                });
            }
        }
        readonly Stopwatch uptime = Stopwatch.StartNew();
        readonly System.Windows.Forms.Timer heartbeat = new System.Windows.Forms.Timer();
        public MainWindow(bool verify) {
            this.verify = verify;
            // WebView2 stores reports per profile and origin. Reuse both on upgrades.
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var legacy = Path.Combine(local, "FuzzyLab", "WebView");
            bool upgrading = !verify && Directory.Exists(legacy);
            string dir = upgrading ? legacy : Path.Combine(local, "keyboardLab", verify ? "Diagnostics" : "WebView");
            Address = upgrading ? "https://fuzzylab.localhost/" : "https://keyboardlab.localhost/";
            Text = "keyboardLab  ·  磁轴急停实验室";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor = Color.FromArgb(244,245,250);
            StartPosition = FormStartPosition.CenterScreen;
            float scale;
            using (Graphics g=CreateGraphics()) scale=g.DpiX / 96f;
            var area = Screen.PrimaryScreen.WorkingArea;
            MinimumSize = new Size(Math.Min(area.Width, (int)(830*scale)), Math.Min(area.Height, (int)(615*scale)));
            ClientSize = new Size(Math.Min(area.Width-30,(int)(1280*scale)), Math.Min(area.Height-60,(int)(824*scale)));
            if (verify) { ShowInTaskbar = false; Opacity = 0; }
            using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.html"))
            using (var m = new MemoryStream()) { s.CopyTo(m); document = m.ToArray(); }
            view.Dock = DockStyle.Fill;
            view.DefaultBackgroundColor = BackColor;
            Controls.Add(view);
            Shown += async delegate {
                try {
                    var env = await CoreWebView2Environment.CreateAsync(null, dir);
                    await view.EnsureCoreWebView2Async(env);
                    var core = view.CoreWebView2;
                    core.Settings.AreDefaultContextMenusEnabled = false;
                    core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                    core.Settings.IsStatusBarEnabled = false;
                    core.Settings.IsZoomControlEnabled = false;
                    core.Settings.AreDevToolsEnabled = false;
                    core.Settings.IsSwipeNavigationEnabled = false;
                    core.NavigationStarting += delegate(object _, CoreWebView2NavigationStartingEventArgs e) {
                        if(e.Uri != Address) e.Cancel = true;
                    };
                    core.NewWindowRequested += delegate(object _, CoreWebView2NewWindowRequestedEventArgs e) {e.Handled=true;};
                    core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
                    core.WebResourceRequested += delegate(object _, CoreWebView2WebResourceRequestedEventArgs e) {
                        if (e.Request.Uri == Address)
                            e.Response=env.CreateWebResourceResponse(new MemoryStream(document),200,"OK","Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store");
                        else if (e.Request.Uri.StartsWith("http", StringComparison.OrdinalIgnoreCase))
                            e.Response=env.CreateWebResourceResponse(null,404,"Not Found","");
                    };
                    core.ProcessFailed += delegate(object _,CoreWebView2ProcessFailedEventArgs failure) {
                        if(failure.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited ||
                           failure.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited) {
                            Interlocked.Increment(ref generation);StopPlay(false);
                        }
                    };
                    core.WebMessageReceived += OnMessage;
                    core.Navigate(Address);
                } catch (Exception e) {
                    Fail("请检查 Microsoft Edge WebView2 运行时与程序的 lib 文件夹。\n" + e.Message);
                }
            };
            Resize += delegate {minimized=WindowState==FormWindowState.Minimized;};
            FormClosing += delegate {
                Interlocked.Increment(ref generation); StopPlay(false);heartbeat.Stop();
                // Allow an outstanding ROG notification session to close before process exit.
                if(lastWorker!=null) lastWorker.Join(3500);
                if(hfxExitFailed)MessageBox.Show("未确认退出 HFX 测试模式，请拔插键盘。","keyboardLab");
            };
            if (verify) {
                heartbeat.Interval = 1000;
                heartbeat.Tick += delegate { if (uptime.Elapsed.TotalSeconds > 18) Fail("自检超时"); };
                heartbeat.Start();
            }
        }

        void Fail(string message) {
            if (verify) File.WriteAllText(Path.Combine(Program.Root,Program.CheckFile+".txt"),message);
            else MessageBox.Show(message,"keyboardLab");
            Environment.ExitCode=1; Close();
        }

        async void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
            if (e.Source != Address) return;
            string cmd=e.TryGetWebMessageAsString();
            switch (cmd) {
            case "play:cs2": case "play:valorant": case "play:cs2:all": case "play:valorant:all":
                try {
                    StopPlay(false);
                    long origin=Interlocked.Read(ref sessionOrigin);
                    if(hfxActive||rogActive) {
                        origin=Stopwatch.GetTimestamp();
                        Interlocked.Exchange(ref previewPlayStart,origin);
                        if(hfxActive)hfxRecording=true;
                    }
                    var live=new PlayRecorder(Handle,origin,cmd.Split(':')[1],cmd.EndsWith(":all"));
                    mouse=new MouseInput(Handle);
                    mouse.LeftEdge+=live.Edge;
                    recorder=live;
                    Text="● 实战采集中  ·  keyboardLab";
                    view.CoreWebView2.PostWebMessageAsJson("{\"type\":\"playStarted\"}");
                } catch(Exception ex) {
                    StopPlay(false);
                    view.CoreWebView2.PostWebMessageAsJson(uiJson.Serialize(new {type="playError",message=ex.Message}));
                }
                break;
            case "finishPlay": if(hfxActive)hfxStop=true; StopPlay(true); break;
            case "cancelPlay": if(hfxActive)hfxStop=true; StopPlay(false); break;
            case "connect": case "connect:digital": case "connect:rog": case "connect:hfx":
                StopPlay(false);
                int id=Interlocked.Increment(ref generation);
                var worker=new Thread(()=>Poll(id,cmd)){ IsBackground=cmd!="connect:hfx", Name="WASD" };
                lastWorker=worker;worker.Start(); break;
            case "hfx:practice":
                if(hfxActive)hfxRecording=true;
                break;
            case "disconnect":
                StopPlay(false);
                Interlocked.Increment(ref generation);
                break;
            case "gear":
                try {Process.Start("https://gearlink.asus.com/");}
                catch {MessageBox.Show("请手动打开华硕 Gear Link。","keyboardLab");}
                break;
            case "hub":
                string hub=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"ATK HUB","ATK HUB.exe");
                try {
                    if (File.Exists(hub)) Process.Start(hub);
                    else Process.Start("https://hub.atk.pro/");
                } catch { MessageBox.Show("请手动打开 ATK HUB 调整 WASD。","keyboardLab"); }
                break;
            default:
                bool summary=cmd.StartsWith("motionCsv:");
                if ((summary || cmd.StartsWith("save:")) && cmd.Length<32000000) {
                    using (var dialog=new SaveFileDialog {DefaultExt="csv",Filter="键程数据 (*.csv)|*.csv", FileName=(summary?"keyboardLab-Motion-":"keyboardLab-")+DateTime.Now.ToString("yyyyMMdd-HHmmss")+".csv"}) {
                        if(dialog.ShowDialog(this)==DialogResult.OK) {
                            try { File.WriteAllText(dialog.FileName,cmd.Substring(summary?10:5),new UTF8Encoding(true)); }
                            catch(Exception ex) { MessageBox.Show(ex.Message,"保存失败"); }
                        }
                    }
                } else if(verify && cmd.StartsWith("verified:") && Interlocked.Exchange(ref finished,1)==0) {
                    try {
                        using (var s=File.Create(Path.Combine(Program.Root,Program.CheckFile+".png")))
                            await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,s);
                        File.WriteAllText(Path.Combine(Program.Root,Program.CheckFile+".txt"),cmd.Substring(9));
                        Close();
                    } catch (Exception ex) { Fail(ex.ToString()); }
                }
                break;
            }
        }

        void Send(int id,string message) {
            if(id!=Generation) return;
            try { BeginInvoke((Action)(()=> {
                if(id==Generation && !IsDisposed && !view.IsDisposed) {
                    if (message.StartsWith("{\"type\":\"error\"")) StopPlay(false);
                    view.CoreWebView2.PostWebMessageAsJson(message);
                }
            })); } catch(InvalidOperationException) {}
        }

        static object RogConfig(bool subscribed) {
            // Model bounds only. The notification report contains no AP/RT settings.
            return new {name="ROG 魔导士 ACE 75 HE",rog=true,digital=true,wasd=true,
                experimental=true, subscribed, travel=3.5,step=.01,rtStep=.01,
                actMin=.10,actMax=3.50,rtMin=.01,rtMax=2.50};
        }
        readonly object readerLock=new object();
        Thread lastWorker;
        volatile bool rogActive,hfxActive,hfxRecording,hfxExitFailed,hfxStop;
        long previewPlayStart;
        void HfxCleanupFailed() {
            hfxExitFailed=true;
            try {BeginInvoke((Action)(()=>{
                if(!IsDisposed)MessageBox.Show(this,"未确认退出 HFX 测试模式，请拔插键盘后再使用。","keyboardLab");
                hfxExitFailed=false;
            }));} catch(InvalidOperationException){}
        }
        void Poll(int id,string device) {
            lock(readerLock) {
                if(id==Generation) ReadKeyboard(id,device);
            }
        }
        void ReadKeyboard(int id,string device) {
            var json = new JavaScriptSerializer();
            string diagnostic=null;
            try {
                if(Program.CheckRog) {
                    if(device!="connect:rog")
                        Send(id,json.Serialize(new {type="error",message=RogHid.ReadError(32),diagnostic="Synthetic M705 / Win32 32",syntheticRog=true}));
                    else
                        Send(id,json.Serialize(new {type="config",config=RogConfig(true),verify,syntheticRog=true,diagnostic="Synthetic M705 / read 22 B"}));
                    return;
                }
                if(Program.CheckHfx) {
                    Send(id,json.Serialize(new {type="config",config=HfxHid.Model(),verify,syntheticHfx=true,setup=device!="connect:hfx"}));
                    return;
                }
                bool isRog=device=="connect:rog";
                bool hfx=device=="connect:hfx";
                bool digital=Program.CheckDigital || device=="connect:digital" || isRog;
                using(var keyboard = hfx ? (IKeyboard)HfxHid.Start(HfxPort.Open(),HfxCleanupFailed,()=>id!=Generation) :
                    digital ? (IKeyboard)new DigitalKeyboard() : FuzzyHid.Open())
                using(var rog = isRog ? RogHid.Open(()=>id!=Generation,out diagnostic) : null) {
                    var config=isRog ? RogConfig(rog.Subscribed) : keyboard.GetConfig();
                    long start=Stopwatch.GetTimestamp();
                    if(id!=Generation)return;
                    hfxRecording=false;
                    hfxStop=false;
                    hfxActive=hfx;rogActive=isRog;
                    Interlocked.Exchange(ref sessionOrigin,start);
                    Send(id,json.Serialize(new {type="config",config,verify,diagnostic}));
                    var buffer=new StringBuilder(768);
                    var depths=new StringBuilder(256);
                    long last=0,status=0,lastDepth=0,lastRefresh=0,lastSignal=-250000;
                    var signal=isRog?new RogHid.Signal():null;
                    while(id==Generation && !(hfx&&hfxStop)) {
                        int a,d,w,s;
                        keyboard.ReadDepth(out a,out d,out w,out s);
                        long now=Stopwatch.GetTimestamp();
                        long us=(long)((now-start)*(1000000.0/Stopwatch.Frequency));
                        if(hfx && !hfxRecording && us>=60000000)
                            throw new IOException("HFX 预览已满 60 秒，已停止监测。");
                        var live=recorder;
                        if(isRog) {
                            // Separate event timestamps. Never turn a digital sample or a
                            // repeated cached value into a travel measurement.
                            int key, microns;
                            for(int i=0;i<32 && rog.TryRead(out key,out microns);i++) {
                                long arrived=Stopwatch.GetTimestamp();
                                lastDepth=(long)((arrived-start)*(1000000.0/Stopwatch.Frequency));
                                signal.Observe(lastDepth,key,microns);
                                if(live!=null)live.AddDepth(arrived,key,microns);
                                if(depths.Length>0)depths.Append(',');
                                depths.Append(lastDepth).Append(',').Append(key).Append(',').Append(microns);
                            }
                            signal.Tick(us,(a>0?1:0)|(d>0?2:0)|(w>0?4:0)|(s>0?8:0));
                            if(id!=Generation)break;
                            rog.Update(us,signal,ref lastRefresh);
                            if(!minimized && us-lastSignal>=250000){
                                lastSignal=us;
                                diagnostic=rog.Diagnostic;
                                Send(id,json.Serialize(new {type="rogSignal",diagnostic,subscribed=rog.Subscribed,
                                    counts=signal.Counts,missing=signal.Missing,seen=signal.Seen,
                                    age=signal.LastPositive<0?-1:Math.Max(0,(us-signal.LastPositive)/1000)}));
                            }
                        }
                        if(live!=null){
                            live.Add(now,a,d,w,s);
                            if(us-status>240000 && !minimized){
                                status=us;
                                long shift=(hfx||isRog)?(long)((Interlocked.Read(ref previewPlayStart)-start)*(1000000.0/Stopwatch.Frequency)):0;
                                Send(id,json.Serialize(live.Progress(now,shift)));
                            }
                            if(minimized){buffer.Clear();depths.Clear();last=us;continue;}
                        }
                        if(buffer.Length>0) buffer.Append(',');
                        buffer.Append(us).Append(',').Append(a).Append(',').Append(d).Append(',').Append(w).Append(',').Append(s);
                        if(us-last>=16500) {
                            Send(id,"{\"type\":\"samples\",\"values\":["+buffer+"],\"depths\":["+depths+"]}");
                            depths.Clear();
                            buffer.Clear(); last=us;
                        }
                    }
                }
            } catch(Exception ex) {
                Send(id,json.Serialize(new {type="error", message=ex.Message,diagnostic}));
            } finally { rogActive=false;hfxActive=false;hfxRecording=false; }
        }
    }
}
