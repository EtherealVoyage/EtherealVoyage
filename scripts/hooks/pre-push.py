#!/usr/bin/env python3
"""Git pre-push 护栏：默认阻断一切对外推送，仅在 Warren 当次明确授权时临时放行。"""
# 触发方式：由未纳入 Git 跟踪的 .git/hooks/pre-push 调用本机 Python 3.14 执行（克隆新环境时需手动重配钩子才生效）
# 为什么故意忽略标准输入传来的分支列表：本项目所有远程推送（含 feature 分支）均为红线动作，必须先征得 Warren 同意
import io
import os
import sys

# Git for Windows 常在非 UTF-8 代码页下调起钩子，重包装为 UTF-8（errors="replace"）可防止中文拦截提示乱码或编码报错
sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")


def main() -> int:
    # 必须严格等于字符串 "1" 才放行；刻意使用单次环境变量而非持久化配置开关，确保授权只对当前这一次 git push 生效，防止事后忘记关闭而误推
    if os.environ.get("ALLOW_PROFILE_PUSH") == "1":
        return 0

    print(
        "[pre-push 拦截] 本项目默认仅在本地管理，禁止自动推送到远程仓库。\n"
        "如需推送，请在获得 Warren 当次明确授权后使用 ALLOW_PROFILE_PUSH=1 临时放行。",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
