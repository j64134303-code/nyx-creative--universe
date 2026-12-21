import React from "react";
import { createRoot } from "react-dom/client";
import PlayStation from "../../src/studios/PlayStation.jsx";

const user = { id: "user-1", email: "nyx-playstation-test@example.test" };
const projects = [{ id: "project-1", title: "NYX Play Station Test" }];
createRoot(document.getElementById("root")).render(
  React.createElement(PlayStation, { user, projects, activeProjectId: "project-1" })
);
