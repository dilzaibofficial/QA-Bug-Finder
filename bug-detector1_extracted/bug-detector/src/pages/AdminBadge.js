import React from "react";

// Gold version of the verified checkmark — marks an official Bug Detector admin/support reply.
function AdminBadge({ size = 13, title = "Bug Detector Admin" }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 22 22"
      fill="none"
      style={{ display: "inline-block", verticalAlign: "middle", marginLeft: 4, flexShrink: 0 }}
      title={title}
    >
      <path
        d="M11 0l2.4 2 3.1-.4 1 3 2.9 1.3-.6 3.1 1.9 2.5-1.9 2.5.6 3.1-2.9 1.3-1 3-3.1-.4L11 22l-2.4-2-3.1.4-1-3-2.9-1.3.6-3.1L.3 11l1.9-2.5-.6-3.1L4.5 4.1l1-3 3.1.4L11 0z"
        fill="#f5a623"
      />
      <path
        d="M6.5 11.3l2.8 2.8 6-6.2"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

export default AdminBadge;
