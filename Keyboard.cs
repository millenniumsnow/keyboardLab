// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Runtime.InteropServices;
using System.Threading;

namespace keyboardLab
{
    public interface IKeyboard : IDisposable
    {
        object GetConfig();
        // Analog readings in micrometres. Digital mode uses 0/1000 for 0/1.
        void ReadDepth(out int a, out int d, out int w, out int s);
    }

    // Opt-in fallback for devices without a documented travel interface.
    // Only request the four movement keys. No hooks or background service.
    internal sealed class DigitalKeyboard : IKeyboard
    {
        [DllImport("user32.dll")] static extern short GetAsyncKeyState(int code);
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
        static extern IntPtr CreateWaitableTimerExW(IntPtr attributes, string name, uint flags, uint access);
        [DllImport("kernel32.dll")] static extern bool SetWaitableTimer(IntPtr h, ref long due, int period, IntPtr callback, IntPtr context, bool resume);
        [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
        IntPtr timer;
        internal DigitalKeyboard()
        {
            timer=CreateWaitableTimerExW(IntPtr.Zero,null,2,0x100002);
            long due=-40000;
            if(timer!=IntPtr.Zero && !SetWaitableTimer(timer,ref due,4,IntPtr.Zero,IntPtr.Zero,false)) Dispose();
        }
        public object GetConfig()
        {
            return new {name="Windows · WASD", digital=true};
        }
        static int State(int code) {return GetAsyncKeyState(code)<0 ? 1000 : 0;}
        public void ReadDepth(out int a,out int d,out int w,out int s)
        {
            if(timer==IntPtr.Zero || WaitForSingleObject(timer,50)!=0) Thread.Sleep(4);
            a=State(0x41); d=State(0x44); w=State(0x57); s=State(0x53);
        }
        public void Dispose()
        {
            if(timer!=IntPtr.Zero){ CloseHandle(timer);timer=IntPtr.Zero; }
        }
    }
}
