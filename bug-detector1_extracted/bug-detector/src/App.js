import { useEffect } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { applyTheme, getStoredTheme } from "./theme";
import { socket } from "./socket";

import Login from "./pages/Login";
import Signup from "./pages/Signup";
import Dashboard from "./pages/Dashboard";
import Upload from "./pages/Upload";
import Reports from "./pages/Reports";
import History from "./pages/History";
import Settings from "./pages/Settings";
import Team from "./pages/team";
import Notes from "./pages/notes";
import Sttared from "./pages/sttared";
import Deleted from "./pages/deleted";
import Chat from "./pages/Chat";
import BugPlus from "./pages/BugPlus";
import ForgotPassword from "./pages/forgotpassword";
import CardTLU from "./pages/cardTLU";
import CardBD from "./pages/cardBD";
import CardCB from "./pages/cardCB";
import CardBSS from "./pages/cardBSS";
import FileStructure from "./pages/filestructure";
import CodeViewer from "./pages/codeviewer";

function App() {
  useEffect(() => {
    applyTheme(getStoredTheme());
  }, []);

  // Real-time account-deletion kick: joins this browser's personal room so
  // the backend can push a force-logout the moment an admin deletes this
  // account, and re-joins automatically after any socket reconnect.
  useEffect(() => {
    const joinUserRoom = () => {
      const userId = localStorage.getItem("user_id");
      if (userId) socket.emit("join_user", { user_id: userId });
    };
    joinUserRoom();
    socket.on("connect", joinUserRoom);

    const onForceLogout = () => {
      localStorage.removeItem("user_id");
      localStorage.removeItem("user_name");
      localStorage.removeItem("user_email");
      localStorage.removeItem("active_team_id");
      alert("Your account has been removed by an administrator.");
      window.location.href = "/";
    };
    socket.on("force_logout", onForceLogout);

    return () => {
      socket.off("connect", joinUserRoom);
      socket.off("force_logout", onForceLogout);
    };
  }, []);

  return (
    <BrowserRouter>
      <Routes>

        <Route path="/" element={<Login />} />
        <Route path="/signup" element={<Signup />} />

        {/* 👇 NEW ROUTE */}
        <Route path="/forgot" element={<ForgotPassword />} />

        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/upload" element={<Upload />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/history" element={<History />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/team" element={<Team />} />
        <Route path="/notes" element={<Notes />} />
        <Route path="/starred" element={<Sttared />} />
        <Route path="/deleted" element={<Deleted />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/bug-plus" element={<BugPlus />} />
        <Route path="/tlu" element={<CardTLU />} />
        <Route path="/bd" element={<CardBD />} />
        <Route path="/cb" element={<CardCB />} />
        <Route path="/bss" element={<CardBSS />} />

        {/* Total Logs Uploaded → File Structure → Code Viewer */}
        <Route path="/file-structure" element={<FileStructure />} />
        <Route path="/code-viewer" element={<CodeViewer />} />

      </Routes>
    </BrowserRouter>
  );
}
export default App;