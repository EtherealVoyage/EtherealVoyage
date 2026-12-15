#!/usr/bin/env python3
"""Git pre-commit 护栏：禁止在主分支直接提交，并检查核心文档字符上限。"""
import io
import os
import subprocess
import sys

# Windows 终端下显式设为 UTF-8，避免中文提示乱码
sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

# 集中配置区：禁止直接提交的分支与文档字符上限
PROTECTED_BRANCHES = {"main", "master"}
DOC_CHAR_LIMITS = {
    "AGENTS.md": 4000,
    "docs/progress.md": 5000,
}


def get_current_branch() -> str:
    result = subprocess.run(
        ["git", "rev-parse", "--abbrev-ref", "HEAD"],
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if result.returncode != 0:
        return ""
    return result.stdout.strip()


def has_commits() -> bool:
    result = subprocess.run(
        ["git", "rev-parse", "--verify", "HEAD"],
        capture_output=True,
        text=True,
    )
    return result.returncode == 0


def main() -> int:
    # 仓库尚未有首次提交时允许初始化提交，避免开局死锁
    if has_commits():
        branch = get_current_branch()
        if branch in PROTECTED_BRANCHES:
            print(
                f"[pre-commit 拦截] 当前处于受保护分支 '{branch}'，"
                "请切到 feature/* 分支后再提交。",
                file=sys.stderr,
            )
            return 1

    # 检查常驻文档是否超限，防止上下文膨胀
    failed = False
    for rel_path, limit in DOC_CHAR_LIMITS.items():
        if os.path.exists(rel_path):
            with open(rel_path, "r", encoding="utf-8") as f:
                length = len(f.read())
            if length > limit:
                print(
                    f"[pre-commit 拦截] {rel_path} 当前 {length} 字符，超过上限 {limit} 字符，请先精简。",
                    file=sys.stderr,
                )
                failed = True

    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
