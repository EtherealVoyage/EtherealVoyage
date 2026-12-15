# 唯一构建与验证脚本：统一执行渲染与自动化校验，避免在终端手敲裸命令
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# 防踩坑：将 Windows System32 放到 PATH 最前，避免 Git 自带工具抢占系统命令
$env:PATH = "C:\Windows\System32;$env:PATH"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

$exitCode = 0
try {
    Write-Host "[1/2] 正在执行 SVG 与 README 渲染..."
    node scripts/render.mjs
    if ($LASTEXITCODE -ne 0) {
        throw "scripts/render.mjs 执行失败，退出码：$LASTEXITCODE"
    }

    Write-Host "[2/2] 正在执行 SVG 安全、体积与链接校验..."
    node scripts/verify.mjs
    if ($LASTEXITCODE -ne 0) {
        throw "scripts/verify.mjs 校验未通过，退出码：$LASTEXITCODE"
    }

    Write-Host "渲染产物更新时间检查："
    Get-ChildItem -Path (Join-Path $ProjectRoot 'assets') -Filter '*.svg' |
        Sort-Object Name |
        ForEach-Object {
            $kb = [math]::Round($_.Length / 1024, 2)
            Write-Host ("  - {0} ({1} KB, 更新于 {2})" -f $_.Name, $kb, $_.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))
        }
}
catch {
    Write-Error $_.Exception.Message
    $exitCode = 1
}

Write-Host "BUILD_EXIT_CODE=$exitCode"
exit $exitCode
