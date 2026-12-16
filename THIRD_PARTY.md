# 第三方组件

- [Microsoft.Web.WebView2 1.0.2903.40](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2903.40) 提供 Windows WebView2 SDK。使用 NuGet 包中 lib/net462 的 Microsoft.Web.WebView2.Core.dll 与 Microsoft.Web.WebView2.WinForms.dll，以及 build/native/x64 的 WebView2Loader.dll。上述 DLL 随包提供，完整许可与声明见 [lib/LICENSE.txt](lib/LICENSE.txt) 和 [lib/NOTICE.txt](lib/NOTICE.txt)。原始 NuGet 包 SHA-256 为 `ef128016dd1e51c59178c827ed5b8aa3322c57afa8675d930f8109505542ad74`。系统 Edge WebView2 Runtime 需另行安装。
- [Lucide](https://lucide.dev/) 图标用于界面。版权与 ISC、MIT 声明保留在 [lib/lucide-LICENSE](lib/lucide-LICENSE)。
- [Manrope](https://github.com/googlefonts/manrope) 用于拉丁字母和数字。字体遵循 SIL Open Font License 1.1，见 [lib/Manrope-OFL.txt](lib/Manrope-OFL.txt)。
- 键帽渲染脚本通过 Windows 本机字体绘制单个按键字符，未分发该系统字体。程序不附带 Blender、Python、厂商驱动或固件。

算法资料和设备支持依据分别列于 [MOVEMENT.md](MOVEMENT.md) 与 [Devices.md](Devices.md)。游戏、产品名称和商标属于各自权利人。

## ROG 键程资料

ROG 75 HE 适配参考 [Mavic-png/key](https://github.com/Mavic-png/key/tree/ad0e3fd7303a9a995d59e7fc2b658d27382a8f7e) 的 PROTOCOL.md 与 depth-live.py。下列 MIT 声明适用于该项目。keyboardLab 的实现按 GPL-3.0-only 分发。

MIT License

Copyright (c) 2026

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## ROG 魔导士 ACE HFX

[Stevey233/rog-falchion-hfx-analog](https://github.com/Stevey233/rog-falchion-hfx-analog/tree/fee59778666ed99b7ab34b1ade0e0aecef1ccd22) 提供了临时测试模式的协议记录和原厂轴体的传感器读数换算表。HfxHid.cs 使用了该表的分档边界。以下 MIT 声明适用于该项目。

MIT License

Copyright (c) 2026 Stevey233

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
