# 第三方组件说明

项目依赖的完整清单及解析版本以 `pnpm-lock.yaml` 为准。各组件继续适用各自许可证。

## SheetJS Community Edition

- 软件包：`xlsx`
- 版本：`0.20.3`
- 用途：学生名单、课表、成绩、座位表及班务数据的 Excel/CSV 读取与导出
- 来源：<https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz>
- 本地文件：`vendor/xlsx-0.20.3.tgz`
- SHA-256：`8DC73FC3B00203E72D176E85B50938627C7B086E607C682E8D3C22C02BB99FE8`
- 许可证：Apache License 2.0
- 版权所有：Copyright (C) 2012-present SheetJS LLC

固定包中保留了 SheetJS 自带的 `LICENSE`。本地保存该包是为了锁定已修复版本并提高中国大陆开发环境的可重复构建能力。
