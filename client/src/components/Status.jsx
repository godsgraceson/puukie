import React from "react";

export function Status({ children, tone = "neutral" }) {
  return <span className={`status status-${tone}`}>{children}</span>;
}
