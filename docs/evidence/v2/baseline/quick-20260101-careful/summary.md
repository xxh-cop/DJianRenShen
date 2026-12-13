# 基线走查（quick · seed=20260101 · careful）

**T0 真实输入 · 2026-12-13T06:31:06.794Z**

| 指标 | 值 |
|------|----|
| 总时长 | 203s |
| 结局 | (未走到结局) |
| 场景数 | 12 |
| 卡壳位置 | - |

## 场景序列

- train_station
- school_gate
- dorm
- playground
- library
- hometown
- teaching_building
- major_building
- study_room
- job_fair
- exam_hall
- auditorium

## 不变量（I11～I18，仅记录不阻断）

- I12: [window:skip] quick_club_recruit at=300 与事件标记冲突 @219 (random)
- I12: [window:skip] quick_competition_signup at=300 与事件标记冲突 @248 (random)
- I12: [window:skip] quick_intern_spring at=400 与事件标记冲突 @531 (fixed)

## 行为观察

（无）

## Console error

（无）
