# 唯一构建与验证脚本：统一串联渲染与安全校验，避免终端手敲散装命令遗漏检查
# 编码限制：本文件必须保持 UTF-8 with BOM 与 CRLF，防止在 Windows PowerShell 环境下中文字符串乱码或解析报错
# 将 PowerShell 自身错误提升为终止异常以便进入 catch 返回非零码；同时强制控制台以 UTF-8 输出中文，避免系统代码页乱码
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# 防踩坑：仅在当前进程将 Windows System32 置顶，避免 Git 自带同名工具（如 find/sort）抢占系统命令
$env:PATH = "C:\Windows\System32;$env:PATH"

# 隐含前提：本脚本位于仓库根目录下一级（scripts/），先切回仓库根目录再调 Node，保证从任何目录调用都不会写偏路径
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

$exitCode = 0
try {
    # 必须严格先渲染再校验，确保 verify.mjs 检验的是本次新落盘产物而非磁盘旧文件；
    # 注意 PowerShell 的 ErrorActionPreference='Stop' 不会捕获外部程序（node）的非零退出码，必须手动检查 $LASTEXITCODE
    Write-Host "[1/2] 正在执行四态 Hero SVG、候选头像、README 渲染与 site/ 配置同步..."
    node scripts/render.mjs
    if ($LASTEXITCODE -ne 0) {
        throw "scripts/render.mjs 执行失败，退出码：$LASTEXITCODE"
    }

    Write-Host "[2/2] 正在执行双端安全、体积、粒子预算与链接对齐校验..."
    node scripts/verify.mjs
    if ($LASTEXITCODE -ne 0) {
        throw "scripts/verify.mjs 校验未通过，退出码：$LASTEXITCODE"
    }

    # 按项目完成标准打印双端正式产物尺寸与最新修改时间，作为本地已重新构建的客观验收证据
    Write-Host "正式产物更新时间检查："
    Get-ChildItem -Path (Join-Path $ProjectRoot 'assets') -Filter '*.svg' |
        Sort-Object Name |
        ForEach-Object {
            $kb = [math]::Round($_.Length / 1024, 2)
            Write-Host ("  - assets/{0} ({1} KB, 更新于 {2})" -f $_.Name, $kb, $_.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))
        }
    $readmeFile = Get-Item -Path (Join-Path $ProjectRoot 'README.md')
    $readmeKb = [math]::Round($readmeFile.Length / 1024, 2)
    Write-Host ("  - {0} ({1} KB, 更新于 {2})" -f $readmeFile.Name, $readmeKb, $readmeFile.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))
    Get-ChildItem -Path (Join-Path $ProjectRoot 'site') -File |
        Sort-Object Name |
        ForEach-Object {
            $kb = [math]::Round($_.Length / 1024, 2)
            Write-Host ("  - site/{0} ({1} KB, 更新于 {2})" -f $_.Name, $kb, $_.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))
        }
    Get-ChildItem -Path (Join-Path $ProjectRoot 'preview') -File |
        Sort-Object Name |
        ForEach-Object {
            $kb = [math]::Round($_.Length / 1024, 2)
            Write-Host ("  - preview/{0} ({1} KB, 更新于 {2})" -f $_.Name, $kb, $_.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))
        }
}
catch {
    Write-Error $_.Exception.Message -ErrorAction Continue
    $exitCode = 1
}

# 约定最后一行固定输出 BUILD_EXIT_CODE=<0|1> 作为自动化调用与验收的唯一成败信号，切勿在此行后追加输出
Write-Host "BUILD_EXIT_CODE=$exitCode"
exit $exitCode
