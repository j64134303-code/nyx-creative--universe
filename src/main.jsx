import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import LegalPage from "./LegalPage.jsx";
import "./index.css";

const path = window.location.pathname.replace(/\/+$/, "") || "/";
const legalType = path === "/privacy" ? "privacy" : path === "/terms" ? "terms" : null;

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {legalType ? <LegalPage type={legalType} /> : <App />}
  </React.StrictMode>
);
