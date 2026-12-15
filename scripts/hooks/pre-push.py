#!/usr/bin/env python3
"""Git pre-push 护栏：默认阻断一切对外推送，仅在 Warren 当次明确授权时临时放行。"""
import io
import os
import sys

# Windows 终端下显式设为 UTF-8，避免中文提示乱码
sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")


def main() -> int:
    # 仅在当次显式设置环境变量 ALLOW_PROFILE_PUSH=1 时放行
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
