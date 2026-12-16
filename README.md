# keyboardLab

Windows 上的 WASD 急停分析工具。选择 CS2 或无畏契约，正常对局后按每组首次左键回看四键输入、模拟移速和低速区间。专用磁轴接口还可以用同一段动作对比触发点和快速触发（RT）设置。

![四键实时监测，界面使用示例数据](docs/live.jpg)

## 快速开始

1. 将便携版完整解压，双击 **keyboardLab.exe**。需要 Windows 10/11 x64、.NET Framework 4.8 和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。
2. ATK / Fuzzy 自动连接。ROG 用户请在右上角设备菜单选择 **ROG 魔导士 ACE HFX** 或 **ROG 魔导士 75 HE · 实验**。HFX 四键键程需手动确认进入临时工厂测试模式，请先阅读下方风险说明。其他键盘可点击 **使用通用 WASD**。不接键盘时可在设备菜单中体验示例。直接打开源码里的 `index.html` 也只有演示功能。
3. 选择游戏，按需调整「移速阈值」。点「开始采集」后切回游戏，可以最小化。打完再点「结束采集」。
4. 点击报告里的彩色编号逐组回放。想保留原始记录时，在下一次测试或退出前导出 CSV。操作和排错见[使用说明](使用说明.txt)。

## 输入方式

| 模式 | 输入与用途 | 行程建议 |
| --- | --- | --- |
| ATK / Fuzzy | 四键深度与板载设置。Fuzzy 63 V2 实测，部分 ATK / Velota 实验适配 | 分组回放 A/D、W/S |
| ROG 魔导士 ACE HFX | 仅 M605 标准版 USB 1.60。桌面短测四键约 200 Hz，实验适配 | 按手填触发参数分组回放 A/D、W/S，步进 0.1 mm |
| ROG 魔导士 ACE 75 HE | USB 有线，单键键程和 Windows 四键并行记录。尚未实机验证 | 从完整单键动作估算低置信度试用值，未读取板载设置 |
| 通用 WASD | Windows 四键开关状态，适合其他 ROG、EV63、MADE68 及普通键盘 | 无毫米值或 RT 建议 |

四种模式都支持左键同步、移速回放与 CSV 导出。

**HFX 使用前请保存工作并关闭 Gear Link。** 临时工厂测试模式可能短暂中断输入或影响第 7 个配置，长时间运行风险未知。建议先备份配置。请对照 Gear Link 和实体 RT 开关手填参数。预览限 60 秒，开始采集后持续到结束，结束时程序尝试退出测试模式。强制结束程序或退出异常后请拔插键盘。只需要开关时序时，可直接选择通用 WASD，避开工厂模式。

ROG 75 HE 需手动选择，连接时会尝试临时请求键程通知，断开时尝试撤销。固件一次只上报一个活动键，按住多键时用 Windows 状态估算移速。详见[型号、验证状态和排错](Devices.md)。

## 报告示例

![合成输入生成的逐次速度回放](docs/report.jpg)

- **每组左键首次按下记为 0 ms**。两次按下相隔至少 250 ms，且距上次松开至少 95 ms 时，才另起一组。最近 240 段在内存中保留，每段覆盖点击前 650 ms 和后 280 ms。持续按住鼠标只统计一次。
- **速度估算**按地面跑动模拟。CS2 参考线为满速 34%，无畏契约为 27.5%，可分别修改。阈值上下 3 个百分点标为临界，历史太短则待定。移动与静止点击都能查看。参考[模型、来源和误差](MOVEMENT.md)。
- **建议需要足够的动作样本**。每个方向组至少 12 次有效松键且两侧各至少 3 次。ATK / Fuzzy 和 HFX 搜索时回放多个行程组合，对重复触发、漏触、复位延迟和点击时的速度进行评估。某组证据不足时保留该组原值。建议需手动在驱动中应用并复测。
- **局限**包括视角变化、跳跃、蹲走、碰撞、装备和技能。游戏菜单点击可能混入，连发中的后续发射无法单独确认。程序没有游戏遥测，无法判定实际开火、命中或游戏内准确速度。尚未在真实对局中校准，请遵守游戏与赛事规则。

## 隐私

仅处理 WASD 数据。ROG 厂商报告可能包含其他键位，收到后立即丢弃无关键位。实战采集中另接收鼠标左键边沿。默认用前台窗口标题过滤点击，可手动切换「所有外部窗口」。不保存标题、鼠标位移或其他键入内容。程序不读取游戏进程、不模拟输入、不发送键盘配置写入、校准或刷写命令。HFX 的临时测试模式有上述风险。

分析在本机完成。最近 30 次正式报告摘要和偏好存储在 `%LOCALAPPDATA%\keyboardLab\WebView`。从旧版升级时沿用原有的 `%LOCALAPPDATA%\FuzzyLab\WebView`。历史支持单条删除和清空。原始曲线不会自动导出。自行导出的 CSV 含行为时间序列，请按需保管。

## 从源码构建

在 Windows x64 下解压源码，打开 PowerShell 7。系统自带的 .NET Framework 4.8 C# 编译器用于编译，测试另需 Node.js 22 或更高版本。WebView2 SDK 依赖已放在 `lib`，不需要 npm 安装步骤。

```powershell
.\test.ps1
.\build.ps1
.\package.ps1
```

- `test.ps1` 运行合成数据测试和 C# 接口、采集器测试，不发送系统输入。
- `build.ps1` 生成 `keyboardLab.exe`，内嵌前端和资源。保留同级 `lib` 文件夹。
- `package.ps1` 重新编译，在 `dist` 生成干净的 GitHub 源码包与含对应源码的 Windows 便携包。使用明确的文件清单，不打包诊断、真实对局或开发缓存。
- 可选的本机诊断为 `.\keyboardLab.exe --verify`（ATK / Fuzzy）和 `.\keyboardLab.exe --verify-digital`（Windows 通用输入）。诊断会连接设备、重新连接、用合成事件检查分析器并输出本地截图和文本。硬件诊断没有参加 CI。运行 `.\keyboardLab.exe --verify-rog` 可检查 75 HE 页面、报告及 CSV。运行 `.\keyboardLab.exe --verify-hfx` 可检查 HFX 参数表、四键分析和报告。两项 ROG 自检均使用合成数据，不打开键盘接口。

## 项目结构

| 文件 | 作用 |
| --- | --- |
| `App.cs`、`Keyboard.cs`、`Hid.cs`、`RogHid.cs`、`HfxHid.cs` | Windows 桌面程序、通用开关读取和专用键程接口 |
| `MouseInput.cs`、`PlayRecorder.cs` | 鼠标左键、时间对齐和有界采集窗口 |
| `analysis.js`、`play.js`、`movement.js`、`rog-analysis.js` | 换向练习、RT 回放、二维地面移速估算 |
| `app.js`、`game-ui.js`、`motion-ui.js`、`report.js`、`rog-ui.js`、`hfx-ui.js` | 监测、逐次回放、导出和历史 |
| `art/switches.py` | 可选的键帽渲染脚本，使用 bpy 4.3 和 Pillow，成品已放入 assets |

## 许可

keyboardLab 自有代码和原创资源以 [GNU GPL 第 3 版](LICENSE)（`GPL-3.0-only`）发布，不提供担保。发布修改版或二进制文件时，请遵守许可证中的声明和对应源码提供要求。第三方组件保留各自的许可，详见[第三方说明](THIRD_PARTY.md)。本项目与游戏和键盘厂商无隶属关系。
