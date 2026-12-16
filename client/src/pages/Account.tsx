import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Eye, EyeOff, LogOut, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { formatINR } from "@/lib/shop";
import { getErrorMessage } from "@/lib/errorMessage";

type Mode = "login" | "register" | "forgot" | "reset";

export default function Account() {
  const utils = trpc.useUtils();
  const resetToken = new URLSearchParams(window.location.search).get("resetToken") ?? "";
  const [signInToken] = useState(() => new URLSearchParams(window.location.search).get("signInToken") ?? "");
  const [mode, setMode] = useState<Mode>(() => resetToken ? "reset" : new URLSearchParams(window.location.search).get("mode") === "register" ? "register" : "login");
  const [linkSignInComplete, setLinkSignInComplete] = useState(false);
  const dashboard = trpc.customer.dashboard.useQuery(undefined, { retry: false, refetchInterval: 15_000, refetchIntervalInBackground: false });
  const logout = trpc.customer.logout.useMutation({ onSuccess: () => { void dashboard.refetch(); toast.success("You’re signed out."); } });
  const cancelOrder = trpc.customer.cancelOrder.useMutation({ onSuccess: () => { void Promise.all([dashboard.refetch(), utils.shop.catalog.invalidate(), utils.shop.admin.orders.invalidate()]); toast.success("Your order has been cancelled."); }, onError: error => toast.error(getErrorMessage(error)) });
  function requestCancellation(orderId: number) {
    const reason = window.prompt("Why are you cancelling this order?");
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error("Please enter a cancellation reason.");
      return;
    }
    cancelOrder.mutate({ id: orderId, reason: reason.trim() });
  }
  const recentOrders = dashboard.data?.orders ?? [];
  const activeOrders = recentOrders.filter(order => ["new", "confirmed", "packed", "shipped"].includes(order.status)).length;
  if (signInToken && !linkSignInComplete) return <AccountShell hideHeader><SignInLinkConfirmation token={signInToken} onSuccess={async () => {
    window.history.replaceState({}, "", "/account");
    toast.success("You’re signed in.");
    await dashboard.refetch();
    setLinkSignInComplete(true);
  }} /></AccountShell>;
  if (mode === "reset" && resetToken) return <AccountShell hideHeader><section className="account-panel account-auth-panel"><div className="account-auth-heading"><span className="eyebrow">YOUR ACCOUNT</span><h1>Choose a new password</h1><p>Set a new password for your Little Bazaar account.</p></div><ResetPasswordForm token={resetToken} onSuccess={() => { window.history.replaceState({}, "", "/account"); setMode("login"); toast.success("Your password has been reset. Please sign in."); }} /><button className="account-auth-back" onClick={() => { window.history.replaceState({}, "", "/account"); setMode("login"); }}>Back to sign in</button></section></AccountShell>;
  if (dashboard.isLoading) return <AccountShell><div className="account-panel account-state-panel">Checking your account…</div></AccountShell>;
  if (dashboard.isError) return <AccountShell><section className="account-panel account-load-error"><h2>We couldn’t check your account</h2><p>Please try again. Your account data is safe.</p><button className="button button-primary" onClick={() => void dashboard.refetch()}>Try again</button></section></AccountShell>;
  if (dashboard.data) return <AccountShell dashboard><div className="account-dashboard-layout">
    <header className="account-dashboard-profile">
      <span className="account-dashboard-avatar" aria-hidden="true">{dashboard.data.name.trim().charAt(0).toUpperCase()}</span>
      <div className="account-dashboard-identity"><h1>{dashboard.data.name}</h1><p>{dashboard.data.email}</p></div>
      <button className="account-dashboard-logout" disabled={logout.isPending} onClick={() => logout.mutate()}><LogOut size={15} />{logout.isPending ? "Logging out…" : "Logout"}</button>
    </header>
    <section className="account-summary-grid" aria-label="Order summary">
      <article className="account-stat-card"><div><span>Total Orders</span><strong>{recentOrders.length}</strong></div></article>
      <article className="account-stat-card"><div><span>In Progress</span><strong>{activeOrders}</strong></div></article>
    </section>
    <section className="account-recent-panel">
      <header className="account-recent-header"><h2>Recent Orders</h2><Link href="/">Shop More</Link></header>
      {recentOrders.length ? <div className="account-orders">{recentOrders.map(order => <article className="account-order" key={order.id}>
        <div className="account-order-top"><div><strong>{order.orderNumber}</strong><small>{new Date(order.createdAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}</small></div><span className={`account-status account-status-${order.status}`}>{order.status}</span></div>
        <div className="account-order-items">{order.items.map(item => { const itemContent = <><span className="account-order-item-image">{item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" /> : null}</span><span>{item.quantity} × {item.productName}{item.selectedOption && <small className="account-order-variant">{item.selectedOption}</small>}</span></>; return item.publicId && item.isActive ? <Link className="account-order-item" href={`/product/${item.publicId}`} key={item.id}>{itemContent}</Link> : <div className="account-order-item" key={item.id}>{itemContent}</div>; })}</div>
        <div className="account-order-footer"><b>{formatINR(order.total)}</b>{["new", "confirmed", "packed"].includes(order.status) && <button className="button button-outline cancel-order-button" disabled={cancelOrder.isPending} onClick={() => requestCancellation(order.id)}>{cancelOrder.isPending ? "Cancelling…" : "Cancel order"}</button>}</div>
      </article>)}</div> : <div className="account-empty"><span className="account-empty-icon"><ShoppingBag size={25} /></span><h3>No orders yet</h3><p>Looks like you haven’t placed any orders yet.<br />Start exploring the collection!</p><Link className="account-shop-button" href="/">Start Shopping</Link></div>}
    </section>
  </div></AccountShell>;
  const isAuthMode = mode === "login" || mode === "register";
  return <AccountShell hideHeader><section className="account-panel account-auth-panel">
    <div className="account-auth-heading"><h1>{mode === "register" ? "Create your account" : mode === "forgot" ? "Reset your password" : "Welcome back"}</h1><p>{mode === "register" ? "Save your orders and follow their progress in one place." : mode === "forgot" ? "We’ll send a secure reset link if the email matches an account." : "Sign in to see your Little Bazaar orders."}</p></div>
    {isAuthMode && <div className="account-auth-tabs" role="tablist" aria-label="Account access"><button id="account-login-tab" type="button" role="tab" aria-controls="account-auth-content" aria-selected={mode === "login"} className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>Sign in</button><button id="account-register-tab" type="button" role="tab" aria-controls="account-auth-content" aria-selected={mode === "register"} className={mode === "register" ? "active" : ""} onClick={() => setMode("register")}>Sign up</button></div>}
    <div id="account-auth-content" role={isAuthMode ? "tabpanel" : undefined} aria-labelledby={isAuthMode ? mode === "login" ? "account-login-tab" : "account-register-tab" : undefined}>
      {mode === "login" ? <LoginForm onSuccess={() => void dashboard.refetch()} onForgotPassword={() => setMode("forgot")} /> : mode === "register" ? <RegisterForm onSuccess={() => void dashboard.refetch()} /> : <ForgotPasswordForm />}
      {mode === "forgot" && <button className="account-auth-back" onClick={() => setMode("login")}>Back to sign in</button>}
    </div>
    {isAuthMode && <Link className="account-home-link" href="/">Back to home</Link>}
  </section></AccountShell>;
}

function AccountShell({ children, hideHeader = false, dashboard = false }: { children: React.ReactNode; hideHeader?: boolean; dashboard?: boolean }) {
  const pageClass = dashboard ? "account-page-dashboard" : hideHeader ? "account-page-auth" : "";
  return <div className={`account-page ${pageClass}`}>{!hideHeader && <header className="account-top"><Link href="/" className="brand-lockup"><span className="brand-mark"><i /><i /><i /><i /></span><span className="brand-name">little bazaar<span>.</span></span></Link><Link href="/" className="account-back">Back to shop</Link></header>}<main>{children}</main></div>;
}
function LoginForm({ onSuccess, onForgotPassword }: { onSuccess: () => void; onForgotPassword: () => void }) {
  const [email, setEmail] = useState("");
  const [linkSent, setLinkSent] = useState(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const login = trpc.customer.login.useMutation({ onSuccess, onError: error => toast.error(getErrorMessage(error)) });
  const requestSignInLink = trpc.customer.requestSignInLink.useMutation({
    onSuccess: () => setLinkSent(true),
    onError: error => toast.error(getErrorMessage(error)),
  });
  function sendSignInLink() {
    if (!emailInput.current?.reportValidity()) return;
    requestSignInLink.mutate({ email: email.trim() });
  }
  return <form className="account-form account-auth-form" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); login.mutate({ email: String(data.get("email")), password: String(data.get("password")) }); }}><label>Email<input ref={emailInput} name="email" type="email" placeholder="name@example.com" value={email} onChange={event => { setEmail(event.target.value); setLinkSent(false); }} required autoComplete="email" /></label><label>Password<PasswordInput name="password" placeholder="Enter your password" required autoComplete="current-password" /></label><div className="account-login-links"><button type="button" className="account-inline-link" onClick={sendSignInLink} disabled={requestSignInLink.isPending}>{requestSignInLink.isPending ? "Sending…" : "Need a verification link?"}</button><button type="button" className="account-inline-link" onClick={onForgotPassword}>Forgot password?</button></div>{linkSent && <p className="account-signin-link-notice" role="status">If an account matches that email, a secure sign-in link has been sent. Check your inbox and spam folder.</p>}<button className="button button-primary full" disabled={login.isPending}>{login.isPending ? "Signing in…" : "Sign in"} <span aria-hidden="true">→</span></button></form>;
}
function RegisterForm({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState("");
  const register = trpc.customer.register.useMutation({ onSuccess, onError: error => toast.error(getErrorMessage(error)) });
  const passwordValid = isStrongPassword(password);
  return <form className="account-form account-auth-form" onSubmit={event => { event.preventDefault(); if (!passwordValid) return; const data = new FormData(event.currentTarget); register.mutate({ name: String(data.get("name")), email: String(data.get("email")), password }); }}><label>Name<input name="name" placeholder="Your name" required minLength={2} autoComplete="name" /></label><label>Email<input name="email" type="email" placeholder="name@example.com" required autoComplete="email" /></label><label>Password<PasswordInput name="password" placeholder="Create a password" required minLength={8} maxLength={128} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} aria-invalid={password.length > 0 && !passwordValid} />{password.length > 0 && !passwordValid && <small className="field-error">Use 8+ characters with a capital letter, number, and symbol. Example: abcd@123A</small>}</label><button className="button button-primary full" disabled={register.isPending || !passwordValid}>{register.isPending ? "Creating…" : "Create account"} <span aria-hidden="true">→</span></button></form>;
}

function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  return <span className="account-password-input"><input {...props} type={visible ? "text" : "password"} /><button type="button" onClick={() => setVisible(value => !value)} aria-label={visible ? "Hide password" : "Show password"}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></span>;
}

function SignInLinkConfirmation({ token, onSuccess }: { token: string; onSuccess: () => Promise<void> }) {
  const signIn = trpc.customer.signInWithLink.useMutation({ onSuccess, onError: error => toast.error(getErrorMessage(error)) });
  useEffect(() => { window.history.replaceState({}, "", "/account"); }, []);
  return <section className="account-panel account-auth-panel"><div className="account-auth-heading"><h1>{signIn.isError ? "Sign-in link unavailable" : "Sign in securely"}</h1><p>{signIn.isError ? getErrorMessage(signIn.error, "This link may have expired or already been used.") : "Continue to your account without entering your password. This link can only be used once."}</p></div>{signIn.isError ? <Link className="button button-primary full account-link-retry" href="/account">Back to sign in</Link> : <button className="button button-primary full account-link-retry" disabled={signIn.isPending} onClick={() => signIn.mutate({ token })}>{signIn.isPending ? "Signing you in…" : "Continue to your account"} <span aria-hidden="true">→</span></button>}</section>;
}

function isStrongPassword(password: string) {
  return password.length >= 8 && password.length <= 128 && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
}

function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const request = trpc.customer.requestPasswordReset.useMutation({ onSuccess: () => setSent(true), onError: error => toast.error(getErrorMessage(error)) });
  if (sent) return <p className="account-reset-notice" role="status">If an account matches that email, a password reset link has been sent. Check your inbox and spam folder.</p>;
  return <form className="account-form account-auth-form" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); request.mutate({ email: String(data.get("email")) }); }}><label>Email<input name="email" type="email" placeholder="name@example.com" required maxLength={320} autoComplete="email" /></label><button className="button button-primary full" disabled={request.isPending}>{request.isPending ? "Sending reset link…" : "Send reset link"} <span aria-hidden="true">→</span></button></form>;
}

function ResetPasswordForm({ token, onSuccess }: { token: string; onSuccess: () => void }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const reset = trpc.customer.resetPassword.useMutation({ onSuccess, onError: error => toast.error(getErrorMessage(error)) });
  const passwordValid = isStrongPassword(password);
  const passwordsMatch = password === confirmation;
  return <form className="account-form account-auth-form" onSubmit={event => { event.preventDefault(); if (!passwordValid || !passwordsMatch) return; reset.mutate({ token, password }); }}><label>New password<PasswordInput required minLength={8} maxLength={128} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} aria-invalid={password.length > 0 && !passwordValid} />{password.length > 0 && !passwordValid && <small className="field-error">Use 8+ characters with a capital letter, number, and symbol.</small>}</label><label>Confirm new password<PasswordInput required autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} aria-invalid={confirmation.length > 0 && !passwordsMatch} />{confirmation.length > 0 && !passwordsMatch && <small className="field-error">Passwords do not match.</small>}</label><button className="button button-primary full" disabled={reset.isPending || !passwordValid || !passwordsMatch}>{reset.isPending ? "Updating password…" : "Reset password"} <span aria-hidden="true">→</span></button></form>;
}
