---
name: spec-kit
description: Auto-activate Spec-Kit lookup and adherence before modifying code.
globs: "**/*"
alwaysApply: true
---

# Spec-Kit Auto-Activation Rule

Loaded by Antigravity / Cursor / coding agents via `.agents/rules/*.md`. No existing instruction file in `.agents/rules/` covers `.specify/` Spec-Kit workflows (`AGENTS.md` covers repo constitution and `.agents/rules/graphify.md` covers graphify only). Linked to `.specify/specs/INDEX.md` and `.specify/memory/constitution.md`.

1. Truoc khi sua hoac them code: doc `.specify/specs/INDEX.md` (ket hop `graphify`), mo dung `spec.md` + `tasks.md` trong `.specify/specs/<id-name>/`.
2. Neu them tinh nang moi chua co spec: tao `.specify/specs/<next-id>-<kebab>/` tu `.specify/templates/{spec,plan,tasks}-template.md` va cap nhat `INDEX.md`.
3. Sau khi hoan tat va chay test/build pass: danh dau `[x]` trong `tasks.md` va cap nhat `spec.md` neu thay doi contract.
