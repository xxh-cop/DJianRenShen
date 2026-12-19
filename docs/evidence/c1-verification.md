# C1 关键节点核实记录

- 核实日期：2026-12-19
- 核实方式：逐条打开官方渠道 / 教育部及部委官方公告，核对时间、名称与入口；无法从统一官方渠道核实的节点保持 `verified: false`，不编造日期。
- 结果：13 个关键节点全部 `verified: true`；6 道考题全部 `verified: true`。
- 数据文件：`src/data/keyNodes.json`、`src/data/sources.json`。

## 本轮核对的 9 条

| 节点 id | 标题 | 核实内容（写入 keyNodes.json） | 官方来源 | 结果 |
|---|---|---|---|---|
| `intern_summer` | 暑期实习 | 大二/大三下学期投递；暑假 6—8 月实习（以企业公告为准）；官方入口改为国家大学生就业服务平台 | [国家大学生就业服务平台](https://24365.ncss.cn)；[平台暑期实习岗位示例（建行四川省分行 2026 年度暑期实习，实习时间 2026 年 7—8 月）](https://24365.smartedu.cn/student/m/jobs/Gb5C72xEgxRdL5XAChW75F/detail.html) | `verified: true` |
| `exchange` | 交换生 | 以本校国际交流处当年通知为准；校际交换一般分春秋季批次报名（示例：重庆大学 2026 年秋季学期交换生第三批 3 月 23 日截止、第四批 4 月 20 日截止）；需准备成绩单、语言成绩与护照 | [重庆大学国际合作与交流处 · 2026 年秋季学期交换生报名通知（第三批）](https://intex.cqu.edu.cn/info/1027/6298.htm)；[第四批](https://intex.cqu.edu.cn/info/1027/6320.htm) | `verified: true` |
| `ia` | 创新大赛 / 挑战杯 | 中国国际大学生创新大赛 2026 年报名 7—9 月，系统 8 月 10 日开放、9 月 25 日 12 时截止；挑战杯以官网当年通知为准；官方入口改为全国大学生创业服务网 | [教育部关于举办中国国际大学生创新大赛（2026）的通知](https://hudong.moe.gov.cn/srcsite/A08/s5672/202607/t20260731_1445670.html)；[全国大学生创业服务网](https://cy.ncss.cn)；[挑战杯官网](https://www.tiaozhanbei.net/) | `verified: true` |
| `baoyan` | 保研 | 大四 9 月下旬—10 月推免服务系统开放（2027 年推免生：2026 年 9 月 18 日起注册，9 月 21 日—10 月 20 日填报志愿与确认）；夏令营各校通知；官方入口由 `baoyan.cqu.edu.cn` 改为全国推免服务系统 | [全国推免服务系统（推免服务系统说明）](https://yz.chsi.com.cn/tm/) | `verified: true` |
| `i20` | 留学申请 | 美国 Common App 8 月 1 日开放；英国 UCAS 2027 入学 5 月 12 日开放、9 月 1 日起可提交、1 月 13 日平等考虑截止（牛津剑桥/医学等为 10 月 15 日）；官方入口补 UCAS | [Common App](https://www.commonapp.org/)；[UCAS Key dates timeline](https://www.ucas.com/advisers/help-and-training/key-dates-timeline)；[UCAS 2027 entry deadline](https://www.ucas.com/events/2027-entry-deadline-for-all-undergraduate-courses-except-those-with-a-15-october-deadline-475546) | `verified: true` |
| `job_autumn` | 秋招 | 大四 9—11 月秋招黄金期（教育部“金秋启航”校园招聘月，2026 年 9—11 月）；部分企业提前批更早；官方入口改为国家大学生就业服务平台 | [教育部部署开展 2027 届全国高校毕业生“金秋启航”校园招聘月活动](http://www.moe.gov.cn/jyb_xwfb/gzdt_gzdt/s5987/202609/t20260924_1451848.html)；[国家大学生就业服务平台](https://24365.ncss.cn) | `verified: true` |
| `job_spring` | 春招补录 | 大四 3—5 月春季招聘（教育部 2026 届高校毕业生“春季促就业攻坚行动”3—5 月）；官方入口改为国家大学生就业服务平台 | [国家大学生就业服务平台 · 特别策划（春季促就业攻坚行动）](https://24365.smartedu.cn/zt)；[国家大学生就业服务平台](https://24365.ncss.cn) | `verified: true` |
| `biyesheng` | 事业单位 | 全年不定期，各单位单独发布公告（如人社部所属单位 2026 年 3 月报名、商务部 2026 年 4 月报名）；官方入口由商业网站改为人社部事业单位公开招聘服务平台 | [人力资源社会保障部事业单位公开招聘服务平台](https://www.sydwgkzp.cn)；[人社部所属单位 2026 年度公开招聘公告](https://www.mohrss.gov.cn/xxgk2020/fdzdgknr/rcrs_4225/sydwrsgl/202603/t20260305_567916.html)；[中国人事考试网转载公告](https://www.cpta.com.cn/notice/2150.html) | `verified: true` |
| `cert` | 专业证书 | 补充核实 4 类常见证书：教师资格笔试一般 3 月 / 9 月（2026 年为 3 月 7 日、9 月 12 日）；法考客观题 9 月、主观题 10 月（2026 年为 9 月 12—13 日、10 月 18 日，6 月 15 日起报名）；注会专业阶段 8 月（2026 年为 8 月 29—30 日）；ACCA 3 / 6 / 9 / 12 月考季；其余证书仍以主管部门当年公告为准 | [中国教育考试网 · 教师资格考试日程](https://ntce.neea.edu.cn/xhtml1/folder/1507/1260-1.htm)；[司法部 · 2026 年法考公告](https://www.moj.gov.cn/pub/sfbgw/zwgkztzl/2026nianzhuanti/2026qgtysfky0611/ksdt20260611/202606/t20260611_536353.html)；[中注协 · 2026 年注会考试报名安排](https://www.cicpa.org.cn/xxfb/news/202603/t20260311_65853.html)；[ACCA Global · Important dates](https://www.accaglobal.com/us/en/student/getting-started/important-dates.html) | `verified: true` |

## 同步修正

- `kaoyan`（此前已 verified）：时间由“大四 9-12 月报名”细化为“大四 9 月下旬预报名、10 月正式报名；12 月下旬初试”，依据[中国研究生招生信息网 2027 年硕士研究生招生工作管理规定](https://yz.chsi.com.cn/kyzx/jybzc/202609/20260924/2293971511.html)。
- `sources.json`：更新 `edu_保研`、`edu_事业单位`；新增 `edu_创新大赛`、`edu_挑战杯`、`edu_UCAS`；补充核实后新增 `edu_夏令营`、`edu_提前批`、`edu_暑期实习`、`edu_教资`、`edu_法考`、`edu_注会`、`edu_ACCA`、`edu_交换`。

## 补充核实：3 道考题（2026-12-19）

| 题目 id | 结论 | 官方依据 | 结果 |
|---|---|---|---|
| `q_baoyan_camp` | 保研夏令营报名多在 5～6 月、活动多在 6～7 月；如重庆交通大学 2026 年夏令营 6 月 6—15 日报名、7 月 4—5 日举行 | [重庆交通大学 2026 年优秀大学生夏令营公告](https://yjszs.cqjtu.edu.cn/info/1099/2716.htm)；[全国推免服务系统](https://yz.chsi.com.cn/tm/) | `verified: true` |
| `q_job_autumn` | 大三暑假前后（6～7 月）已有提前批；如科大讯飞 2027 届提前批简章 2026 年 7 月 1 日发布 | [郑州大学就业网 · 科大讯飞 2027 届提前批简章](https://job.zzu.edu.cn/campus/view/id/1018547)；[国家大学生就业服务平台](https://24365.ncss.cn) | `verified: true` |
| `q_intern_summer` | 暑期实习网申多集中在大三下学期 3～5 月；如深交所 2026 年暑期实习生 4 月 3 日发布、4 月 26 日截止 | [深圳证券交易所 2026 年暑期实习生招收启事](http://www.szse.cn/aboutus/online/infonotice/t20260403_619832.html)；[国家大学生就业服务平台](https://24365.ncss.cn) | `verified: true` |

- `quiz.json`：3 道题改为 `verified: true` 并补充示例说明与来源；6 道题现已全部核实，前测 / 复测从全部题目抽取。

## 说明

- `exchange` 已按高校国际交流处官方通知示例核实并设为 `verified: true`；具体报名时间仍以本校国际交流处当年通知为准。
