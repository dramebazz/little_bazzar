import { useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { formatINR } from "@/lib/shop";
import { getErrorMessage } from "@/lib/errorMessage";

type Mode = "login" | "register" | "forgot" | "reset";

export default function Account() {
  const resetToken = new URLSearchParams(window.location.search).get("resetToken") ?? "";
  const [mode, setMode] = useState<Mode>(() => resetToken ? "reset" : new URLSearchParams(window.location.search).get("mode") === "register" ? "register" : "login");
  const me = trpc.customer.me.useQuery(undefined, { staleTime: 30_000 });
  const orders = trpc.customer.orders.useQuery(undefined, { enabled: Boolean(me.data), retry: false, staleTime: 30_000 });
  const logout = trpc.customer.logout.useMutation({ onSuccess: () => { void me.refetch(); toast.success("You’re signed out."); } });
  const cancelOrder = trpc.customer.cancelOrder.useMutation({ onSuccess: () => { void orders.refetch(); toast.success("Your order has been cancelled."); }, onError: error => toast.error(getErrorMessage(error)) });
  function requestCancellation(orderId: number) {
    const reason = window.prompt("Why are you cancelling this order?");
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error("Please enter a cancellation reason.");
      return;
    }
    cancelOrder.mutate({ id: orderId, reason: reason.trim() });
  }
  if (mode === "reset" && resetToken) return <AccountShell><section className="account-panel"><span className="eyebrow">YOUR ACCOUNT</span><h1>Choose a new password</h1><p className="account-intro">Set a new password for your Little Bazaar account.</p><ResetPasswordForm token={resetToken} onSuccess={() => { window.history.replaceState({}, "", "/account"); setMode("login"); toast.success("Your password has been reset. Please sign in."); }} /><div className="account-switch account-switch-back"><button onClick={() => { window.history.replaceState({}, "", "/account"); setMode("login"); }}>Back to sign in</button></div></section></AccountShell>;
  if (me.isLoading) return <AccountShell><div className="account-panel">Checking your account…</div></AccountShell>;
  if (me.isError) return <AccountShell><section className="account-panel account-load-error"><h2>We couldn’t check your account</h2><p>Please try again. Your account data is safe.</p><button className="button button-primary" onClick={() => void me.refetch()}>Try again</button></section></AccountShell>;
  if (me.data) return <AccountShell><section className="account-panel account-dashboard"><div className="account-heading"><div><span className="eyebrow">YOUR LITTLE BAZAAR</span><h1>Welcome, {me.data.name.split(" ")[0]}.</h1><p>{me.data.email}</p></div><button className="button button-outline" onClick={() => logout.mutate()}>Sign out</button></div><h2>Your orders</h2>{orders.isLoading ? <p className="account-muted">Loading your orders…</p> : orders.isError ? <div className="account-load-error"><p>We couldn’t load your orders right now.</p><button className="button button-outline" onClick={() => void orders.refetch()}>Try again</button></div> : orders.data?.length ? <div className="account-orders">{orders.data.map(order => <article className="account-order" key={order.id}><div className="account-order-top"><div><strong>{order.orderNumber}</strong><small>{new Date(order.createdAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}</small></div><span className={`account-status account-status-${order.status}`}>{order.status}</span></div><div className="account-order-items">{order.items.map(item => { const itemContent = <><span className="account-order-item-image">{item.imageUrl ? <img src={item.imageUrl} alt="" /> : null}</span><span>{item.quantity} × {item.productName}</span></>; return item.publicId && item.isActive ? <Link className="account-order-item" href={`/product/${item.publicId}`} key={item.id}>{itemContent}</Link> : <div className="account-order-item" key={item.id}>{itemContent}</div>; })}</div><div className="account-order-footer"><b>{formatINR(order.total)}</b>{["new", "confirmed", "packed"].includes(order.status) && <button className="button button-outline cancel-order-button" disabled={cancelOrder.isPending} onClick={() => requestCancellation(order.id)}>{cancelOrder.isPending ? "Cancelling…" : "Cancel order"}</button>}</div></article>)}</div> : <div className="account-empty"><h3>No orders linked yet</h3><p>Use this email at checkout and your future orders will appear here.</p><Link className="button button-primary" href="/">Start shopping</Link></div>}</section></AccountShell>;
  return <AccountShell><section className="account-panel"><span className="eyebrow">YOUR ACCOUNT</span><h1>{mode === "register" ? "Create your account" : mode === "forgot" ? "Reset your password" : "Welcome back"}</h1><p className="account-intro">{mode === "register" ? "Save your orders and follow their progress in one place." : mode === "forgot" ? "Enter your account email and we’ll send a secure reset link if it matches an account." : "Sign in to see your Little Bazaar orders."}</p>{mode === "login" ? <LoginForm onSuccess={() => void me.refetch()} /> : mode === "register" ? <RegisterForm onSuccess={() => void me.refetch()} /> : <ForgotPasswordForm />} {mode === "login" && <button className="account-inline-link" onClick={() => setMode("forgot")}>Forgot password?</button>}<div className={`account-switch ${mode === "login" ? "" : "account-switch-back"}`}>{mode === "login" ? <button onClick={() => setMode("register")}>Create an account</button> : <button onClick={() => setMode("login")}>Back to sign in</button>}</div></section></AccountShell>;
}

function AccountShell({ children }: { children: React.ReactNode }) {
  return <div className="account-page"><header className="account-top"><Link href="/" className="brand-lockup"><span className="brand-mark"><i /><i /><i /><i /></span><span className="brand-name">little bazaar<span>.</span></span></Link><Link href="/" className="account-back">Back to shop</Link></header><main>{children}</main></div>;
}
function LoginForm({ onSuccess }: { onSuccess: () => void }) {
  const login = trpc.customer.login.useMutation({ onSuccess, onError: error => toast.error(getErrorMessage(error)) });
  return <form className="account-form" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); login.mutate({ email: String(data.get("email")), password: String(data.get("password")) }); }}><label>Email<input name="email" type="email" required autoComplete="email" /></label><label>Password<input name="password" type="password" required autoComplete="current-password" /></label><button className="button button-primary full" disabled={login.isPending}>{login.isPending ? "Signing in…" : "Sign in"}</button></form>;
}
function RegisterForm({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState("");
  const register = trpc.customer.register.useMutation({ onSuccess, onError: error => toast.error(getErrorMessage(error)) });
  const passwordValid = isStrongPassword(password);
  return <form className="account-form" onSubmit={event => { event.preventDefault(); if (!passwordValid) return; const data = new FormData(event.currentTarget); register.mutate({ name: String(data.get("name")), email: String(data.get("email")), password }); }}><label>Name<input name="name" required minLength={2} autoComplete="name" /></label><label>Email<input name="email" type="email" required autoComplete="email" /></label><label>Password<input name="password" type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} aria-invalid={password.length > 0 && !passwordValid} />{password.length > 0 && !passwordValid && <small className="field-error">Use 8+ characters with a capital letter, number, and symbol. Example: abcd@123A</small>}</label><button className="button button-primary full" disabled={register.isPending || !passwordValid}>{register.isPending ? "Creating…" : "Create account"}</button></form>;
}

function isStrongPassword(password: string) {
  return password.length >= 8 && password.length <= 128 && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
}

function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const request = trpc.customer.requestPasswordReset.useMutation({ onSuccess: () => setSent(true), onError: error => toast.error(getErrorMessage(error)) });
  if (sent) return <p className="account-reset-notice" role="status">If an account matches that email, a password reset link has been sent. Check your inbox and spam folder.</p>;
  return <form className="account-form" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); request.mutate({ email: String(data.get("email")) }); }}><label>Email<input name="email" type="email" required maxLength={320} autoComplete="email" /></label><button className="button button-primary full" disabled={request.isPending}>{request.isPending ? "Sending reset link…" : "Send reset link"}</button></form>;
}

function ResetPasswordForm({ token, onSuccess }: { token: string; onSuccess: () => void }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const reset = trpc.customer.resetPassword.useMutation({ onSuccess, onError: error => toast.error(getErrorMessage(error)) });
  const passwordValid = isStrongPassword(password);
  const passwordsMatch = password === confirmation;
  return <form className="account-form" onSubmit={event => { event.preventDefault(); if (!passwordValid || !passwordsMatch) return; reset.mutate({ token, password }); }}><label>New password<input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} aria-invalid={password.length > 0 && !passwordValid} />{password.length > 0 && !passwordValid && <small className="field-error">Use 8+ characters with a capital letter, number, and symbol.</small>}</label><label>Confirm new password<input type="password" required autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} aria-invalid={confirmation.length > 0 && !passwordsMatch} />{confirmation.length > 0 && !passwordsMatch && <small className="field-error">Passwords do not match.</small>}</label><button className="button button-primary full" disabled={reset.isPending || !passwordValid || !passwordsMatch}>{reset.isPending ? "Updating password…" : "Reset password"}</button></form>;
}
