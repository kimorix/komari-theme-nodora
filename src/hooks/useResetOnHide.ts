import * as React from "react";

/**
 * 首页离开后只是藏起来，组件状态会留着；菜单、浮层这类临时状态要在离开时收起，免得回来还开着。
 * reset 必须是稳定引用。
 */
export function useResetOnHide(reset: () => void) {
  React.useEffect(() => reset, [reset]);
}
