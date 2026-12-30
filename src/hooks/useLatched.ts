import * as React from "react";

/** 条件成立过一次就一直为真，直到组件卸载。 */
export function useLatched(value: boolean): boolean {
  const [latched, setLatched] = React.useState(value);
  if (value && !latched) {
    setLatched(true);
  }
  return value || latched;
}
