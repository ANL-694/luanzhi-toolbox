import type { ReactNode } from "react";

interface UninstallerLayoutProps {
  children: ReactNode;
}

/**
 * 持久化外壳：左上角小号品牌标（图标 + 中文标准字，绝对定位不占布局），
 * 中间略偏上为居中标语图，下方内容区按卸载步骤切换。与安装器同款布局。
 */
export default function UninstallerLayout({ children }: UninstallerLayoutProps) {
  return (
    <div className="installer-app">
      <div className="brand-corner">
        <img className="corner-icon" src="/logo/luanzhi-mark.svg" alt="" draggable={false} />
        <span className="brand-name">乱枝工具箱</span>
      </div>

      <div className="tagline">
        <h1 className="brand-headline">乱枝工具箱</h1>
      </div>

      <div className="installer-content">{children}</div>
    </div>
  );
}
