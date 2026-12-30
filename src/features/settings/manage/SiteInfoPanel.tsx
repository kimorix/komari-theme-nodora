import { InstancePanel } from "@/components/layout/InstancePanel";

/** 当前主题与延迟绑定概况。 */
export function SiteInfoPanel({ themeName, bindings }: { themeName: string; bindings: string }) {
  return (
    <InstancePanel title="站点信息">
      <dl className="tm-info">
        <div>
          <dt>主题</dt>
          <dd>{themeName}</dd>
        </div>
        <div>
          <dt>已绑定 Ping</dt>
          <dd>{bindings}</dd>
        </div>
      </dl>
    </InstancePanel>
  );
}
