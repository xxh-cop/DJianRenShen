# 自动走查结果（quick · seed=20260101 · first）

**自动测试，非真人数据 · 2026-12-12T02:15:15.645Z**

| 指标 | 值 |
|------|----|
| 总时长 | 81s |
| 结局 | (未走到结局) |
| 场景数 | 10 |
| 违反不变量 | 3 |
| Console error | 0 |

## 违反不变量

- I4: playerX 从 420 回退到 352
- I4: playerX 从 352 回退到 192
- I10: 3s 后没有任何 audio 在播放（可能没加载或全部 paused）

## 经过的场景序列

- train_station
- school_gate
- dorm
- playground
- library
- hometown
- teaching_building
- major_building
- job_fair
- auditorium

## 结局快照 state

```json
{
  "endingId": null,
  "windows": 3,
  "forks": 0,
  "scenes": []
}
```
