import { InstancePanel } from "@/components/layout/InstancePanel";
import { usePreferences } from "@/hooks/usePreferences";
import { SwitchRow } from "./ToggleRow";

/** 深浅色是每台设备自己的偏好，不进站点设置，切换立即生效。 */
export function AppearanceToggle() {
  const { resolvedAppearance, setAppearance } = usePreferences();
  return (
    <InstancePanel title="外观" description="深浅色只影响当前浏览器，立即生效。">
      <SwitchRow
        title="深色模式"
        checked={resolvedAppearance === "dark"}
        onChange={(dark) => setAppearance(dark ? "dark" : "light")}
      />
    </InstancePanel>
  );
}
