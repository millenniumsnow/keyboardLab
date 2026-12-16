// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace keyboardLab
{
    // Runs independently of the WebView animation loop, even when minimized.
    internal sealed class PlayRecorder
    {
        struct Frame
        {
            public long T; public int A, D, W, S;
        }
        struct DepthFrame
        {
            public long T; public int Key, Microns;
        }
        readonly Queue<DepthFrame> depthRing=new Queue<DepthFrame>();
        readonly Queue<long[]> savedDepths=new Queue<long[]>();
        const int Pre=650000, Post=280000;
        const int Capacity=240;
        readonly Queue<Frame> ring=new Queue<Frame>();
        readonly Queue<long> pending=new Queue<long>();
        readonly Queue<long[]> saved=new Queue<long[]>();
        readonly List<long> markers=new List<long>();
        readonly object sync=new object();
        readonly string game;
        readonly bool otherWindows;
        readonly IntPtr owner;
        readonly long origin;
        readonly uint pidSelf=(uint)Process.GetCurrentProcess().Id;
        readonly Func<bool> testFocus;
        long Microseconds(long ticks){return (long)((ticks-origin)*(1000000.0/Stopwatch.Frequency));}
        IntPtr lastWindow;
        long lastWindowCheck=-1000000;
        long lastPress=-1000000;
        long lastRelease=-1000000;
        int firstClicks;
        bool eligible,down;
        public PlayRecorder(IntPtr owner,long origin,string game,bool otherWindows,Func<bool> testFocus=null)
        {
            this.owner=owner; this.origin=origin; this.game=game; this.otherWindows=otherWindows; this.testFocus=testFocus;
        }

        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr hwnd,StringBuilder title,int count);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
        [DllImport("user32.dll")] static extern IntPtr GetShellWindow();

        // Only inspect the foreground window title, never open the game process.
        bool Allowed(long us)
        {
            if(testFocus!=null)return testFocus();
            var hwnd=GetForegroundWindow();
            if(hwnd==lastWindow && us-lastWindowCheck<250000)return eligible;
            lastWindow=hwnd; lastWindowCheck=us;
            if(hwnd==IntPtr.Zero || hwnd==owner || hwnd==GetShellWindow()) return eligible=false;
            uint pid;
            GetWindowThreadProcessId(hwnd,out pid);
            if(pid==pidSelf)return eligible=false;
            if(otherWindows)return eligible=true;
            var title=new StringBuilder(256);
            GetWindowTextW(hwnd,title,256);
            string s=title.ToString().Trim();
            // Match the actual game title, not a browser page mentioning the game.
            if(s.IndexOf("Chrome",StringComparison.OrdinalIgnoreCase)>=0 ||
                s.IndexOf("Edge",StringComparison.OrdinalIgnoreCase)>=0 ||
                s.IndexOf("Firefox",StringComparison.OrdinalIgnoreCase)>=0)return eligible=false;
            if(game=="cs2")return eligible=s.Equals("Counter-Strike 2",StringComparison.OrdinalIgnoreCase) ||
                s.Equals("反恐精英2") || s.Equals("反恐精英 2") || s.Equals("CS2",StringComparison.OrdinalIgnoreCase) ||
                s.Equals("Counter-Strike 2 - Direct3D 11",StringComparison.OrdinalIgnoreCase) ||
                s.Equals("Counter-Strike 2 - Vulkan",StringComparison.OrdinalIgnoreCase);
            return eligible=s.Equals("VALORANT",StringComparison.OrdinalIgnoreCase) || s.Equals("无畏契约") ||
                s.Equals("特戰英豪");
        }

        public void Edge(long ticks,bool pressed)
        {
            long us=Microseconds(ticks);
            lock(sync) {
                if(!pressed){ if(down)lastRelease=us;down=false;return; }
                if(down || us<0 || !Allowed(us)) return;
                down=true;
                // Merge clicks of a single burst. A long hold contributes just one edge.
                bool first=us-lastPress>=250000 && us-lastRelease>=95000;
                lastPress=us;
                if(!first)return;
                firstClicks++;
                if(markers.Count>=64)markers.RemoveAt(0);
                markers.Add(us);
                pending.Enqueue(us);
            }
        }
        // ROG sends one key per report. Keep actual events independent of
        // the regular four-key sampling clock even when no reports arrive.
        public void AddDepth(long ticks,int key,int microns)
        {
            if((key!='A' && key!='D' && key!='W' && key!='S') || microns<0 || microns>3500) return;
            long us=Microseconds(ticks);
            lock(sync) {
                while(depthRing.Count>=1024)depthRing.Dequeue();
                depthRing.Enqueue(new DepthFrame{T=us,Key=key,Microns=microns});
            }
        }
        public void Add(long ticks,int a,int d,int w,int s)
        {
            long us=Microseconds(ticks);
            lock(sync) {
                ring.Enqueue(new Frame{T=us,A=a,D=d,W=w,S=s});
                while(ring.Count>0 && ring.Peek().T<us-Pre-Post-200000)ring.Dequeue();
                while(depthRing.Count>0 && depthRing.Peek().T<us-Pre-Post-200000)depthRing.Dequeue();
                while(pending.Count>0 && us-pending.Peek()>=Post)Extract(pending.Dequeue());
            }
        }
        void Extract(long t)
        {
            var data=new List<long>(2400){t};
            foreach(Frame f in ring) {
                long relative=f.T-t;
                if(relative < -Pre || relative>Post)continue;
                data.Add(relative);data.Add(f.A);data.Add(f.D);data.Add(f.W);data.Add(f.S);
            }
            if(data.Count<61)return;
            var reports=new List<long>();
            foreach(DepthFrame f in depthRing) {
                long relative=f.T-t;
                if(relative < -Pre || relative>Post)continue;
                reports.Add(relative);reports.Add(f.Key);reports.Add(f.Microns);
            }
            if(saved.Count==Capacity){saved.Dequeue();savedDepths.Dequeue();}
            saved.Enqueue(data.ToArray());
            savedDepths.Enqueue(reports.ToArray());
        }
        public object Progress(long ticks,long markerShift=0)
        {
            long us=Microseconds(ticks);
            lock(sync){
                bool focused=Allowed(us);
                var m=markers.ToArray();markers.Clear();
                if(markerShift!=0)for(int i=0;i<m.Length;i++)m[i]+=markerShift;
                return new {type="playStatus",elapsed=us/1000,clicks=firstClicks,windows=saved.Count,focused,markers=m};
            }
        }
        public object Finish(long ticks)
        {
            lock(sync){
                while(pending.Count>0)Extract(pending.Dequeue());
                return new {type="playFinished",duration=(ticks-origin)*1000L/Stopwatch.Frequency,clicks=firstClicks,windows=saved.ToArray(),depths=savedDepths.ToArray()};
            }
        }
    }
}
