import React from "react";
import { cn } from "../../ui/cn";
import { cellsOn, GAUGE_CELLS, type GaugeInfo } from "./gauge";

interface Props {
  gauge: GaugeInfo;
  /** 宽度；数字为 px，或 "full" 撑满 */
  width?: number | "full";
  height?: number;
  gap?: number;
  className?: string;
}

/** 额度电量格：5 格，琥珀=正常，红=告急，灰=出错/未配置；无满格基准时显示一条细灰线 */
export const FuelCells: React.FC<Props> = ({ gauge, width = 32, height = 4, gap = 2, className }) => {
  const style: React.CSSProperties = {
    width: width === "full" ? "100%" : width,
    height,
    gap,
  };
  if (gauge.ratio === null && !gauge.broken) {
    return (
      <div className={cn("flex items-center", className)} style={style}>
        <div className="w-full h-px bg-white/[0.14]" />
      </div>
    );
  }
  const on = cellsOn(gauge.ratio);
  const onCls =
    gauge.tone === "red" ? "bg-danger" : gauge.tone === "gray" ? "bg-white/10" : "bg-amber";
  return (
    <div className={cn("flex", className)} style={style}>
      {Array.from({ length: GAUGE_CELLS }).map((_, i) => (
        <i
          key={i}
          className={cn("flex-1 rounded-[1.5px]", i < on ? onCls : "bg-white/10")}
          style={{ height }}
        />
      ))}
    </div>
  );
};
