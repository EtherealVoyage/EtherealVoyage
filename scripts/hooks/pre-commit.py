#!/usr/bin/env python3
"""Git pre-commit 护栏：禁止在主分支直接提交，并检查核心文档字符上限。"""
# 触发方式：由未纳入 Git 跟踪的 .git/hooks/pre-commit 调用本机 Python 3.14 执行（克隆新环境时需手动重配钩子才生效）
# 隐含前提：Git 执行钩子时默认将仓库根目录作为工作目录，下方直接使用相对路径读取文档
import io
import os
import subprocess
import sys

# Git for Windows 常在 MSYS/sh 默认代码页下启动钩子，若不重包装为 UTF-8，打印中文拦截提示时易乱码甚至抛出 UnicodeEncodeError；
# errors="replace" 可确保编码兼容异常不会反过来阻断正常报错
sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

# 集中护栏阈值：
# - PROTECTED_BRANCHES：把“禁改 main”红线前置到提交阶段，强制日常改动都在 feature/* 分支推进；
# - DOC_CHAR_LIMITS：按完整档治理规范硬卡常驻指导、进度账本与技术决定档案长度，避免新对话接手时被膨胀的历史流水账撑爆上下文
PROTECTED_BRANCHES = {"main", "master"}
DOC_CHAR_LIMITS = {
    "AGENTS.md": 4000,
    "docs/progress.md": 5000,
    "docs/decisions.md": 8000,
}


def get_current_branch() -> str:
    # 显式指定 UTF-8 解码避免分支名含非 ASCII 字符时崩溃；游离 HEAD 状态下返回 "HEAD"，不会误判为主分支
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
    # 空仓库在首次提交前不存在 HEAD 且默认停在 main/master，若不跳过分支拦截会导致连初始化提交都无法完成（开局死锁）
    if has_commits():
        branch = get_current_branch()
        if branch in PROTECTED_BRANCHES:
            print(
                f"[pre-commit 拦截] 当前处于受保护分支 '{branch}'，"
                "请切到 feature/* 分支后再提交。",
                file=sys.stderr,
            )
            return 1

    # 注意：这里直接检查工作区文件而非 Git 暂存区快照，且 Python 文本模式会将 CRLF 折叠为 \n 后统计 Unicode 字符数；
    # 只要工作区文档超限就会拦截当前提交，强迫先精简归档再落盘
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
