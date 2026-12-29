import type { ReactNode } from "react";

interface ProfileRowProps {
  label: string;
  children: ReactNode;
  mono?: boolean;
}

/** 画像卡片里的一行“名称 / 值”。 */
export function ProfileRow({ label, children, mono }: ProfileRowProps) {
  return (
    <div className="ip-profile-row">
      <dt>{label}</dt>
      <dd className={mono ? "is-mono" : undefined}>{children}</dd>
    </div>
  );
}
