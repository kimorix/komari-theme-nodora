// 详情页加载骨架：首次进入（路由分包下载中、节点列表未就绪）时代替孤零零的转圈，
// 版式与真实页面一致（顶栏 → 主信息卡 → 6 个指标 → 图表），数据到来时不跳动。
// 样式在全局 surface.css，路由懒加载阶段也能显示。
export function InstanceSkeleton({ label = "正在加载实例" }: { label?: string }) {
  return (
    <div className="page-skel" role="status" aria-label={label} aria-busy="true">
      <div className="page-skel-bar">
        <span className="page-skel-line" style={{ width: 112, height: 30, borderRadius: 999 }} />
        <span className="page-skel-line page-skel-hide-sm" style={{ width: 160 }} />
      </div>
      <div className="page-skel-card page-skel-hero">
        <span className="page-skel-line" style={{ width: 48, height: 48, borderRadius: 14 }} />
        <div className="page-skel-stack">
          <span className="page-skel-line" style={{ width: "38%", height: 20 }} />
          <span className="page-skel-line" style={{ width: "24%" }} />
          <span className="page-skel-line" style={{ width: "62%", height: 22, borderRadius: 999 }} />
        </div>
      </div>
      <div className="page-skel-kpis">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="page-skel-card page-skel-stack" key={index}>
            <span className="page-skel-line" style={{ width: "40%", height: 10 }} />
            <span className="page-skel-line" style={{ width: "58%", height: 22 }} />
            <span className="page-skel-line" style={{ width: "100%", height: 4 }} />
          </div>
        ))}
      </div>
      <div className="page-skel-card page-skel-chart">
        <span className="page-skel-line" style={{ width: 96 }} />
        <span className="page-skel-line page-skel-fill" />
      </div>
    </div>
  );
}
