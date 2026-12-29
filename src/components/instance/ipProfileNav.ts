import { useSearchParams } from "react-router";

// 画像面板的网址约定单独放一个轻量模块：首页卡片上的 V4/V6 标签只需要“打开”这个动作，
// 不必把整个画像面板（含样式）打进首页主包，面板本身按需懒加载。

export const IP_PROFILE_PARAM = "profile";
/** 首页原地打开画像时，网址里同时带上节点：?profile=v4&node=<uuid>。 */
export const IP_PROFILE_NODE_PARAM = "node";
/** 由界面点击压入历史的打开状态会在 location.state 里打这个标记，关闭时用 history.back() 撤掉它。 */
export const PUSHED_FLAG = "ipProfilePushed";

/** 首页 V4/V6 标签：原地打开画像（压一条历史，返回手势即可关闭，列表滚动位置不动）。 */
export function useOpenHomeIpProfile() {
  const [, setSearchParams] = useSearchParams();
  return (uuid: string, family: 4 | 6) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set(IP_PROFILE_PARAM, `v${family}`);
        params.set(IP_PROFILE_NODE_PARAM, uuid);
        return params;
      },
      { preventScrollReset: true, state: { [PUSHED_FLAG]: true } },
    );
}

/** 网址里是否带着首页画像参数（决定要不要去懒加载面板）。 */
export function useHomeIpProfileRequested() {
  const [searchParams] = useSearchParams();
  return Boolean(searchParams.get(IP_PROFILE_PARAM) && searchParams.get(IP_PROFILE_NODE_PARAM));
}
