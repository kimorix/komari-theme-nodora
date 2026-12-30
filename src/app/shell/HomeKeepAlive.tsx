import * as React from "react";
import { UNSAFE_LocationContext as LocationContext } from "react-router";
import { HomeDashboard } from "@/pages/Home";

/**
 * 首页保活：离开时只藏起来，返回时直接接上，不重新搭建卡片。没到过首页就不渲染。
 * 藏着的时候首页的副作用（订阅、定时器、全局快捷键）都会停掉，回来再接上最新数据。
 *
 * 首页的筛选、分栏选中项都读网址，所以藏着时让它一直看到离开前的那个网址，
 * 不受详情页、流量页的参数影响。路由库没有提供公开的冻结方式，只能替换它的 LocationContext。
 */
export function HomeKeepAlive({ active }: { active: boolean }) {
  const current = React.useContext(LocationContext);
  const [lastHome, setLastHome] = React.useState(active ? current : null);
  const [revisited, setRevisited] = React.useState(false);
  if (active && lastHome !== current) {
    setLastHome(current);
  }
  if (!active && lastHome && !revisited) {
    setRevisited(true);
  }
  const location = active ? current : lastHome;
  if (!location) {
    return null;
  }
  return (
    <div className="home-keep" hidden={!active}>
      <React.Activity mode={active ? "visible" : "hidden"}>
        <LocationContext.Provider value={location}>
          <HomeDashboard revisited={revisited} />
        </LocationContext.Provider>
      </React.Activity>
    </div>
  );
}
