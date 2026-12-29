import { useLocation, useNavigate, useSearchParams } from "react-router";
import type { IpFamily } from "./ipAddress";
import { IP_PROFILE_NODE_PARAM, IP_PROFILE_PARAM, PUSHED_FLAG } from "./ipProfileNav";

const FAMILY_BY_PARAM: Record<string, IpFamily> = { v4: 4, "4": 4, v6: 6, "6": 6 };

/**
 * 画像抽屉的打开状态写在网址 ?profile=v4|v6：能深链，手机返回手势即可关闭。
 * 由界面点击打开的会压一条历史并打标记，关闭时退回那条历史；直接深链进来的则改写网址。
 */
export function useProfileParam() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isPushed = Boolean((location.state as Record<string, unknown> | null)?.[PUSHED_FLAG]);

  const show = (family: IpFamily, { push = false } = {}) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set(IP_PROFILE_PARAM, `v${family}`);
        return params;
      },
      {
        replace: !push,
        preventScrollReset: true,
        state: push || isPushed ? { [PUSHED_FLAG]: true } : null,
      },
    );
  };

  const close = () => {
    if (isPushed) {
      void navigate(-1);
      return;
    }
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.delete(IP_PROFILE_PARAM);
        params.delete(IP_PROFILE_NODE_PARAM);
        return params;
      },
      { replace: true, preventScrollReset: true, state: null },
    );
  };

  return {
    /** 网址请求的地址类型；没有或无法识别时为 null。 */
    requested: FAMILY_BY_PARAM[searchParams.get(IP_PROFILE_PARAM) ?? ""] ?? null,
    nodeUuid: searchParams.get(IP_PROFILE_NODE_PARAM) ?? "",
    show,
    close,
  };
}
