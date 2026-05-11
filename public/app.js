const { useCallback, useEffect, useMemo, useRef, useState } = React;

const API_URL = "";
const REFRESH_KEY = "jwt03.refreshToken";

function decodeJwt(token) {
  if (!token) return null;

  try {
    const payload = token.split(".")[1];
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return null;
  }
}

function validateAuthForm(form, mode) {
  const errors = {};

  if (!form.username.trim() || form.username.trim().length < 3) {
    errors.username = "El usuario debe tener al menos 3 caracteres.";
  }

  if (mode === "register" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
    errors.email = "Ingresa un correo valido.";
  }

  if (!form.password || form.password.length < 6) {
    errors.password = "La contrasena debe tener al menos 6 caracteres.";
  }

  return errors;
}

function App() {
  const [page, setPage] = useState("home");
  const [user, setUser] = useState(null);
  const [accessToken, setAccessToken] = useState(null);
  const [expiresAt, setExpiresAt] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [message, setMessage] = useState(null);
  const [board, setBoard] = useState("Selecciona una vista protegida.");
  const [logs, setLogs] = useState([]);
  const accessTokenRef = useRef(null);

  const addLog = useCallback((text) => {
    setLogs((current) => [`${new Date().toLocaleTimeString()} - ${text}`, ...current].slice(0, 6));
  }, []);

  const storeSession = useCallback((data) => {
    setUser({
      id: data.id,
      username: data.username,
      email: data.email,
      roles: data.roles || [],
    });
    setAccessToken(data.accessToken);
    accessTokenRef.current = data.accessToken;
    localStorage.setItem(REFRESH_KEY, data.refreshToken);

    const decoded = decodeJwt(data.accessToken);
    setExpiresAt(decoded ? decoded.exp * 1000 : Date.now() + (data.expiresIn || 60) * 1000);
  }, []);

  const clearSession = useCallback(() => {
    setUser(null);
    setAccessToken(null);
    accessTokenRef.current = null;
    setExpiresAt(null);
    localStorage.removeItem(REFRESH_KEY);
    setPage("login");
  }, []);

  const refreshAccessToken = useCallback(async () => {
    const refreshToken = localStorage.getItem(REFRESH_KEY);

    if (!refreshToken) {
      throw new Error("No hay refresh token guardado.");
    }

    addLog("Solicitando nuevo access token con refresh token.");

    const response = await fetch(`${API_URL}/api/auth/refreshtoken`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });

    const data = await response.json();

    if (!response.ok) {
      clearSession();
      throw new Error(data.message || "No se pudo refrescar la sesion.");
    }

    storeSession(data);
    addLog("Access token renovado automaticamente.");
    return data.accessToken;
  }, [addLog, clearSession, storeSession]);

  const apiFetch = useCallback(
    async (url, options = {}, retry = true) => {
      const headers = {
        ...(options.headers || {}),
      };

      if (accessTokenRef.current) {
        headers.Authorization = `Bearer ${accessTokenRef.current}`;
      }

      const response = await fetch(url, { ...options, headers });

      if (response.status === 401 && retry) {
        const newToken = await refreshAccessToken();

        return apiFetch(url, {
          ...options,
          headers: {
            ...(options.headers || {}),
            Authorization: `Bearer ${newToken}`,
          },
        }, false);
      }

      return response;
    },
    [refreshAccessToken]
  );

  useEffect(() => {
    accessTokenRef.current = accessToken;
  }, [accessToken]);

  useEffect(() => {
    const refreshToken = localStorage.getItem(REFRESH_KEY);

    if (refreshToken && !accessToken) {
      refreshAccessToken().catch((error) => {
        addLog(error.message);
      });
    }
  }, []);

  useEffect(() => {
    if (!expiresAt) return undefined;

    const delay = Math.max(expiresAt - Date.now() + 800, 1000);
    const timeoutId = window.setTimeout(() => {
      refreshAccessToken().catch((error) => addLog(error.message));
    }, delay);

    return () => window.clearTimeout(timeoutId);
  }, [expiresAt, refreshAccessToken, addLog]);

  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, []);

  const roles = user?.roles || [];
  const canModerate = roles.includes("ROLE_MODERATOR") || roles.includes("ROLE_ADMIN");
  const canAdmin = roles.includes("ROLE_ADMIN");

  const secondsLeft = useMemo(() => {
    if (!expiresAt) return "-";
    return Math.max(0, Math.ceil((expiresAt - now) / 1000));
  }, [expiresAt, now]);

  const submitAuth = async (event, mode, form, setErrors) => {
    event.preventDefault();
    setMessage(null);

    const validation = validateAuthForm(form, mode);
    setErrors(validation);

    if (Object.keys(validation).length) {
      return;
    }

    const payload =
      mode === "register"
        ? { username: form.username.trim(), email: form.email.trim(), password: form.password, roles: [form.role] }
        : { username: form.username.trim(), password: form.password };

    const response = await fetch(`${API_URL}/api/auth/${mode === "register" ? "signup" : "signin"}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (!response.ok) {
      setMessage({ type: "bad", text: data.message || "No se pudo completar la operacion." });
      return;
    }

    if (mode === "register") {
      setMessage({ type: "ok", text: "Usuario registrado. Ahora inicia sesion." });
      setPage("login");
      return;
    }

    storeSession(data);
    setPage("home");
    setMessage({ type: "ok", text: "Sesion iniciada correctamente." });
    addLog("Sesion iniciada. Access token guardado solo en memoria.");
  };

  const signout = async () => {
    const refreshToken = localStorage.getItem(REFRESH_KEY);

    if (refreshToken) {
      await fetch(`${API_URL}/api/auth/signout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      }).catch(() => {});
    }

    clearSession();
    setMessage({ type: "ok", text: "Sesion cerrada. Refresh token invalidado." });
    addLog("Sesion cerrada y refresh token eliminado.");
  };

  const loadBoard = async (kind) => {
    setBoard("Cargando...");

    try {
      const response = await apiFetch(`${API_URL}/api/test/${kind}`);
      const text = await response.text();
      setBoard(response.ok ? text : text || `Error ${response.status}`);
      addLog(`Solicitud a /api/test/${kind}: ${response.status}`);
    } catch (error) {
      setBoard(error.message);
      addLog(error.message);
    }
  };

  return (
    <div className="app-shell">
      <nav className="nav">
        <div className="brand">
          <span className="brand-mark">JWT</span>
          <span>Refresh Lab</span>
        </div>

        <div className="nav-links">
          <button className={`nav-button ${page === "home" ? "active" : ""}`} onClick={() => setPage("home")}>
            Inicio
          </button>

          {!user && (
            <>
              <button className={`nav-button ${page === "login" ? "active" : ""}`} onClick={() => setPage("login")}>
                Iniciar sesion
              </button>
              <button className={`nav-button ${page === "register" ? "active" : ""}`} onClick={() => setPage("register")}>
                Registro
              </button>
            </>
          )}

          {user && (
            <>
              <button className="nav-button" onClick={() => loadBoard("user")}>Usuario</button>
              {canModerate && <button className="nav-button" onClick={() => loadBoard("mod")}>Moderador</button>}
              {canAdmin && <button className="nav-button" onClick={() => loadBoard("admin")}>Administrador</button>}
              <button className="danger" onClick={signout}>Cerrar sesion</button>
            </>
          )}
        </div>
      </nav>

      <main className="main">
        {message && <div className={`message ${message.type}`}>{message.text}</div>}

        {page === "login" && <AuthForm mode="login" onSubmit={submitAuth} />}
        {page === "register" && <AuthForm mode="register" onSubmit={submitAuth} />}
        {page === "home" && (
          <Home
            user={user}
            roles={roles}
            secondsLeft={secondsLeft}
            board={board}
            logs={logs}
            onLoadBoard={loadBoard}
            onRefresh={refreshAccessToken}
            canModerate={canModerate}
            canAdmin={canAdmin}
          />
        )}
      </main>
    </div>
  );
}

function AuthForm({ mode, onSubmit }) {
  const [form, setForm] = useState({
    username: "",
    email: "",
    password: "",
    role: "user",
  });
  const [errors, setErrors] = useState({});
  const isRegister = mode === "register";

  const update = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  return (
    <section className="auth-panel">
      <p className="eyebrow">{isRegister ? "Nueva cuenta" : "Acceso"}</p>
      <h1>{isRegister ? "Registro" : "Iniciar sesion"}</h1>
      <p>
        {isRegister
          ? "Crea usuarios con rol para comprobar como cambia la navegacion."
          : "El access token queda en memoria y el refresh token se conserva en LocalStorage."}
      </p>

      <form className="form" onSubmit={(event) => onSubmit(event, mode, form, setErrors)} noValidate>
        <div className="field">
          <label htmlFor="username">Usuario</label>
          <input id="username" value={form.username} onChange={(event) => update("username", event.target.value)} />
          {errors.username && <p className="error">{errors.username}</p>}
        </div>

        {isRegister && (
          <div className="field">
            <label htmlFor="email">Correo</label>
            <input id="email" type="email" value={form.email} onChange={(event) => update("email", event.target.value)} />
            {errors.email && <p className="error">{errors.email}</p>}
          </div>
        )}

        <div className="field">
          <label htmlFor="password">Contrasena</label>
          <input id="password" type="password" value={form.password} onChange={(event) => update("password", event.target.value)} />
          {errors.password && <p className="error">{errors.password}</p>}
        </div>

        {isRegister && (
          <div className="field">
            <label htmlFor="role">Rol inicial</label>
            <select id="role" value={form.role} onChange={(event) => update("role", event.target.value)}>
              <option value="user">Usuario</option>
              <option value="moderator">Moderador</option>
              <option value="admin">Administrador</option>
            </select>
          </div>
        )}

        <button className="primary" type="submit">{isRegister ? "Crear cuenta" : "Entrar"}</button>
      </form>
    </section>
  );
}

function Home({ user, roles, secondsLeft, board, logs, onLoadBoard, onRefresh, canModerate, canAdmin }) {
  return (
    <div className="layout">
      <section className="panel hero-copy">
        <p className="eyebrow">Panel de autenticacion</p>
        <h1>{user ? `Hola, ${user.username}` : "JWT con refresh token"}</h1>
        <p>
          Esta pantalla prueba rutas protegidas por rol, cierre de sesion con invalidacion en base de datos y renovacion automatica del access token.
        </p>

        <div className="role-strip">
          {(roles.length ? roles : ["Invitado"]).map((role) => (
            <span className="role-pill" key={role}>{role.replace("ROLE_", "")}</span>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>Estado de sesion</h2>
        <div className="section">
          <div className="status-grid">
            <div className="metric">
              <span>Access token</span>
              <strong>{user ? "En memoria" : "Sin sesion"}</strong>
            </div>
            <div className="metric">
              <span>Refresh token</span>
              <strong>{localStorage.getItem(REFRESH_KEY) ? "LocalStorage" : "No guardado"}</strong>
            </div>
            <div className="metric">
              <span>Expira en</span>
              <strong>{secondsLeft} s</strong>
            </div>
          </div>

          <div className="actions">
            <button className="secondary" onClick={() => onLoadBoard("all")}>Publico</button>
            {user && <button className="primary" onClick={() => onLoadBoard("user")}>Usuario</button>}
            {canModerate && <button className="secondary" onClick={() => onLoadBoard("mod")}>Moderador</button>}
            {canAdmin && <button className="secondary" onClick={() => onLoadBoard("admin")}>Administrador</button>}
            {user && <button className="secondary" onClick={() => onRefresh()}>Refrescar ahora</button>}
          </div>

          <div className="board-output">{board}</div>

          <div className="log">
            {logs.length ? logs.map((entry) => <div className="log-entry" key={entry}>{entry}</div>) : <div className="log-entry">Sin eventos todavia.</div>}
          </div>
        </div>
      </section>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
