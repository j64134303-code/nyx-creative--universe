import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import LegalPage from "./LegalPage.jsx";
import "./index.css";

class NYXErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error("NYX screen error:", error, info?.componentStack || "");
  }

  handleRecover = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <main style={{
          minHeight: "100vh",
          display: "grid",
          placeContent: "center",
          gap: "14px",
          padding: "28px",
          boxSizing: "border-box",
          background: "#0b0712",
          color: "#f5efff",
          fontFamily: "DM Sans, sans-serif",
          textAlign: "center"
        }}>
          <div style={{ color: "#c4a5fd", fontSize: "13px", letterSpacing: "2px", fontWeight: 700 }}>NYX CREATIVE UNIVERSE</div>
          <h1 style={{ margin: 0, fontSize: "22px" }}>NYX hit a screen error</h1>
          <p style={{ maxWidth: "300px", margin: "0 auto", color: "#b9adc8", fontSize: "14px", lineHeight: 1.6 }}>
            Your work has not been deliberately cleared. Reload NYX to try opening the workspace again.
          </p>
          <button type="button" onClick={this.handleRecover} style={{
            justifySelf: "center",
            border: 0,
            borderRadius: "12px",
            padding: "12px 20px",
            background: "#8b5cf6",
            color: "#fff",
            fontWeight: 700,
            cursor: "pointer"
          }}>Reload NYX</button>
        </main>
      );
    }
    return this.props.children;
  }
}

const path = window.location.pathname.replace(new RegExp("/+$"), "") || "/";
const legalType = path === "/privacy" ? "privacy" : path === "/terms" ? "terms" : null;

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <NYXErrorBoundary>
      {legalType ? <LegalPage type={legalType} /> : <App />}
    </NYXErrorBoundary>
  </React.StrictMode>
);
