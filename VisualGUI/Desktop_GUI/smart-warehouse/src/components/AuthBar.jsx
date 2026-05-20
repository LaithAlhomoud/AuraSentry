import { useState } from "react";
import useWarehouseStore, { authCapAllows } from "../store/warehouseStore";

export default function AuthBar() {
  const authEnforced = useWarehouseStore((s) => s.authEnforced);
  const authUser = useWarehouseStore((s) => s.authUser);
  const caps = useWarehouseStore((s) => s.authCapabilities);
  const loginDjango = useWarehouseStore((s) => s.loginDjango);
  const logoutDjango = useWarehouseStore((s) => s.logoutDjango);

  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  if (!authEnforced) return null;

  if (authUser) {
    const noUi =
      authEnforced &&
      !authCapAllows(authEnforced, caps, "can_view_grid") &&
      !authCapAllows(authEnforced, caps, "can_view_twin") &&
      !authCapAllows(authEnforced, caps, "can_view_analytics");
    return (
      <div className="absolute right-5 top-5 z-[60] flex max-w-[min(420px,calc(100%-2.5rem))] flex-col gap-1 rounded-2xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white/80 backdrop-blur">
        <div className="flex items-center gap-2">
          <span className="max-w-[160px] truncate">{authUser.display_name || authUser.username}</span>
          <button
            type="button"
            onClick={() => logoutDjango()}
            className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 hover:bg-white/10"
          >
            Sign out
          </button>
        </div>
        {noUi && (
          <div className="text-[10px] text-amber-200/80">
            No UI access for this warehouse — check your Warehouse user profile in Django admin (tabs / role).
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="absolute right-5 top-5 z-[60] w-[min(360px,calc(100%-2.5rem))] rounded-2xl border border-amber-500/25 bg-black/55 p-3 text-xs text-white/85 backdrop-blur">
      <div className="mb-2 font-semibold text-amber-100/90">Sign in (Django)</div>
      {err && <div className="mb-2 text-red-200/90">{err}</div>}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          className="flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 outline-none"
          placeholder="Username"
          autoComplete="username"
          value={u}
          onChange={(e) => setU(e.target.value)}
        />
        <input
          className="flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 outline-none"
          placeholder="Password"
          type="password"
          autoComplete="current-password"
          value={p}
          onChange={(e) => setP(e.target.value)}
        />
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setErr(null);
            setBusy(true);
            try {
              const r = await loginDjango(u, p);
              if (!r.ok) setErr(r.error || "Login failed");
              else setP("");
            } catch (e) {
              setErr(e?.message || "Login failed");
            } finally {
              setBusy(false);
            }
          }}
          className="rounded-lg border border-cyan-500/30 bg-cyan-500/15 px-3 py-1.5 font-medium text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-50"
        >
          {busy ? "…" : "Sign in"}
        </button>
      </div>
    </div>
  );
}
