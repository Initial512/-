# 合约边界

OpenAPI定义传输请求和结果信封。模型content仍为原始JSON字符串，允许非法JSON/length响应通过传输，交现有客户端失败处理，不能服务端静默改写。

client-reference保存本次实际源码中的手写业务Schema/约束参考，不作为Python运行代码；精确行为由scripts/compatibility.mjs调用仓库客户端原实现验证。新响应requirePortion=true，旧响应读取宽松；nullable营养与排除项保留。后端不实现第二套营养计算。

M1新增限制：JPEG必须解码有效、哈希匹配、最长边≤1280；正文≤7MiB；UUID操作键；目录版本匹配；用户文字长度沿用客户端上限。未来适配层负责裁剪/trim与版本协商。没有每日总结AI端点。

M1所有请求同属一个本地测试身份；不得视为多用户安全验收。取消只覆盖queued和已完成状态；真实dispatch/uncertain/费用语义留M3。202返回已完成是确定性Mock约定，GET不执行任务。
