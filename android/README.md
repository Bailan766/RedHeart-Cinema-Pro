# Android 构建说明

当前版本：3.5.2，`versionCode=11`。项目概览见 [README](../README.md)，维护细节见 [交接文档](../交接文档.md)。

## 环境

| 工具 | 本项目使用值 |
| --- | --- |
| Java | JDK 17 |
| Gradle | Wrapper 固定为 8.9 |
| Android Gradle Plugin | 8.7.0 |
| Android SDK | Platform 35；安装构建所需 Build Tools |
| 本机 SDK 路径 | `C:\Android\Sdk` |
| 本机 JDK 路径 | `C:\Program Files\Eclipse Adoptium\jdk-17.0.19.10-hotspot` |

第一次构建可能需要联网下载 Gradle 和依赖。APK 构建不需要 Node.js、npm 或 Python；界面资源已随工程保存。

## 本地配置

本机已有 `local.properties`、`keystore.properties` 和发布签名文件，**不要用示例覆盖现有配置或重新生成签名**。新环境才需要复制示例并填写实际值。

`local.properties` 格式参考 `local.properties.example`：

| 配置 | 用途 |
| --- | --- |
| `sdk.dir` | Android SDK 路径 |
| `REDHEART_API_DOMAINS` | 逗号分隔的 HTTPS API 地址 |
| `REDHEART_IMAGE_DOMAINS` | 逗号分隔的 HTTPS 图片来源 |
| `REDHEART_TOKEN` | API 访问令牌 |
| `REDHEART_DEVICE_ID` | 请求使用的设备标识 |

四个 `REDHEART_*` 值也支持环境变量，环境变量优先。不要在文档、截图或日志中输出令牌、签名密码。

可选的新内容源使用 `CURRENT_SOURCE_BASE`、`CURRENT_SOURCE_KEY`、`CURRENT_SOURCE_IV`，封面使用 `CURRENT_SOURCE_IMAGE_KEY`、`CURRENT_SOURCE_IMAGE_IV`，同样从环境变量或本地配置读取。缺少接口配置时该源不可选。列表、搜索、详情请求经原生层编码和解码；播放前按内容编号获取详情，网络重试失败后重新获取一次地址。请求不导入第三方用户 token，设备标识在本机生成。接口内容中的广告条目会被排除。调试记录、运行响应及临时播放地址仅保存在忽略目录中。

发布构建读取 `keystore.properties`，格式参考同名 `.example`。当前签名文件为 `signing/redheart-release.jks`，别名 `redheart`。缺少签名配置时 Gradle 仍可能生成未签名包，不能把它当作可安装发布包交付。

## 快速构建

英文目录下，在本目录执行：

```powershell
.\gradlew.bat assembleRelease --no-daemon --console=plain
```

当前 Windows 工作目录含中文。虽然已有 `android.overridePathCheck=true`，之前仍出现过测试类加载失败；本机成功构建采用临时英文盘符映射。以下命令仅调整当前 PowerShell 进程环境，结束时恢复并移除映射。若 `R:` 已被占用，请在整段命令中改用其他空闲盘符。

```powershell
$projectPath = 'D:\红心'
$jdkPath = 'C:\Program Files\Eclipse Adoptium\jdk-17.0.19.10-hotspot'
if (Test-Path 'R:\') { throw 'R: 已被占用，请使用空闲盘符' }
if (!(Test-Path "$jdkPath\bin\java.exe")) { throw '请填写有效的 JDK 17 路径' }
subst.exe R: $projectPath
if ($LASTEXITCODE -ne 0) { throw '创建临时盘符失败' }
$savedPath = $env:Path
$savedJavaHome = $env:JAVA_HOME
Push-Location 'R:\android'
try {
    $env:JAVA_HOME = $jdkPath
    $env:Path = "$jdkPath\bin;C:\Windows\System32;C:\Windows"
    .\gradlew.bat assembleRelease --no-daemon --console=plain
    if ($LASTEXITCODE -ne 0) { throw '发布构建失败' }
} finally {
    Pop-Location
    $env:Path = $savedPath
    $env:JAVA_HOME = $savedJavaHome
    subst.exe R: /d
}
```

构建产物：`app/build/outputs/apk/release/app-release.apk`。发布后按版本复制到项目根目录，保留旧包，勿混用 `app-debug.apk`。

## 按改动选择检查

用户偏好快速交付。普通界面修改只需完成构建并快速检查受影响操作，不必重复跑整套测试。

修改缓存、播放列表或召回解析逻辑时，在同样的构建环境执行：

```powershell
.\gradlew.bat testDebugUnitTest --no-daemon --console=plain
```

需要调试包时执行 `assembleDebug`。调试签名与发布签名不同，不可直接互相覆盖安装。

当前 `app/build.gradle` 设置了 `lint.checkReleaseBuilds=false`。这是此前发布 Lint 长时间无进展后的保留配置，**发布构建成功不代表 Lint 已通过**；当时没有完成根因定位。

## 发布时同步

1. 更新 `app/build.gradle` 的 `versionCode` 和 `versionName`，版本码需递增。
2. 同步 `app/src/main/assets/index.html` 中的版本文字和资源查询参数；当前是 `?v=11`。
3. 继续使用现有发布签名；新增内置资源时同步 `LocalRouter.java` 的资源路由表。
4. 构建成功后交付带版本号的 APK，并更新根目录 README 和交接文档。

新版界面仅维护 `app/src/main/assets/`，不从根目录 `static/` 同步。

## 3.5.1 播放与切源验证

运行 `node --test tests/source-switch.test.cjs` 检查源切换；修改播放代理后运行 `testDebugUnitTest`。公开测试源仅有 3 条 HLS 示例流，第三方内容接口尚未接通。
