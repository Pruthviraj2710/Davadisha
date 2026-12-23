import { ArrowLeft, Eye, EyeOff, ShieldCheck, UserPlus } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { useAuth } from "@/auth/AuthContext";
import { PageLayout } from "@/components/layout/PageLayout";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/i18n";
import { getLocalizedApiErrorMessage } from "@/i18n/helpers";

type AuthMode = "login" | "register";

function sanitizeRedirectTarget(rawTarget: unknown): string | null {
  if (typeof rawTarget !== "string") return null;
  const trimmed = rawTarget.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (trimmed.startsWith("/login")) return null;
  return trimmed;
}

export function LoginPage() {
  const { t } = useLanguage();
  const { isAuthenticated, user, authLoading, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const initialMode: AuthMode = searchParams.get("mode") === "register" ? "register" : "login";
  const [mode, setMode] = useState<AuthMode>(initialMode);

  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const passwordRuleId = useId();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const stateFrom = (location.state as { from?: unknown } | null)?.from;
  const requestedRedirect = sanitizeRedirectTarget(searchParams.get("next") ?? stateFrom);

  useEffect(() => {
    document.title = t("loginPage.pageTitle");
  }, [t]);

  const resolveDestinationForUser = (role: string): string => {
    if (role === "admin") {
      return requestedRedirect ?? "/admin";
    }
    if (requestedRedirect && !requestedRedirect.startsWith("/admin")) {
      return requestedRedirect;
    }
    return "/";
  };

  if (!authLoading && isAuthenticated && user) {
    return <Navigate to={resolveDestinationForUser(user.role)} replace />;
  }

  const handleModeChange = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMessage(null);
    setPassword("");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmedEmail)) {
      setErrorMessage(t("loginPage.validationEmail"));
      return;
    }

    if (mode === "register") {
      const cleanedName = name.trim().replace(/\s+/g, " ");
      if (cleanedName.length < 2) {
        setErrorMessage(t("loginPage.validationName"));
        return;
      }
      const byteLength = new TextEncoder().encode(password).length;
      if (byteLength < 8 || byteLength > 72) {
        setErrorMessage(t("loginPage.validationPasswordRegister"));
        return;
      }
    } else if (!password) {
      setErrorMessage(t("loginPage.validationPasswordSignIn"));
      return;
    }

    setSubmitting(true);
    try {
      const signedInUser =
        mode === "register"
          ? await register(name.trim().replace(/\s+/g, " "), trimmedEmail, password)
          : await login(trimmedEmail, password);

      setPassword("");
      navigate(resolveDestinationForUser(signedInUser.role), { replace: true });
    } catch (err) {
      setErrorMessage(getLocalizedApiErrorMessage(err, t, t("status.unexpectedError")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageLayout>
      <div className="mx-auto max-w-[500px] space-y-3">
        <Link
          to="/"
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#145C46] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t("loginPage.backHome")}</span>
        </Link>

        <Card>
          <CardHeader className="space-y-3 border-b border-[#D5E0DA] p-4 sm:p-5">
            <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] p-1">
              <button
                type="button"
                aria-pressed={mode === "login"}
                onClick={() => handleModeChange("login")}
                className={
                  mode === "login"
                    ? "min-h-[44px] rounded-md bg-white px-2.5 py-2 text-sm font-semibold text-[#145C46] ring-1 ring-inset ring-[#B8CEC2]"
                    : "min-h-[44px] rounded-md px-2.5 py-2 text-sm font-medium text-[#485D55] hover:text-[#172F27]"
                }
              >
                {t("loginPage.signInTab")}
              </button>
              <button
                type="button"
                aria-pressed={mode === "register"}
                onClick={() => handleModeChange("register")}
                className={
                  mode === "register"
                    ? "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md bg-white px-2.5 py-2 text-sm font-semibold text-[#145C46] ring-1 ring-inset ring-[#B8CEC2]"
                    : "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md px-2.5 py-2 text-sm font-medium text-[#485D55] hover:text-[#172F27]"
                }
              >
                <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("loginPage.registerTab")}</span>
              </button>
            </div>

            <div className="space-y-1">
              <h1 id="main-heading" tabIndex={-1} className="text-xl font-bold tracking-tight text-[#172F27] sm:text-2xl">
                {mode === "register" ? t("loginPage.registerHeading") : t("loginPage.signInHeading")}
              </h1>
              <CardDescription className="text-sm leading-snug">
                {mode === "register" ? t("loginPage.registerSub") : t("loginPage.signInSub")}
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent className="space-y-4 p-4 sm:p-5">
            <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
              {errorMessage && (
                <Alert variant="error" role="alert">
                  <AlertTitle>{t("loginPage.errorTitle")}</AlertTitle>
                  <AlertDescription>{errorMessage}</AlertDescription>
                </Alert>
              )}

              {mode === "register" && (
                <div className="space-y-1">
                  <label htmlFor={nameId} className="block text-sm font-semibold text-[#172F27]">
                    {t("loginPage.nameLabel")}
                  </label>
                  <Input
                    id={nameId}
                    name="name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    autoComplete="name"
                    enterKeyHint="next"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t("loginPage.namePlaceholder")}
                  />
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor={emailId} className="block text-sm font-semibold text-[#172F27]">
                  {t("loginPage.emailLabel")}
                </label>
                <Input
                  id={emailId}
                  name="email"
                  type="email"
                  required
                  autoComplete="username"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="next"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("loginPage.emailPlaceholder")}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={passwordId} className="block text-sm font-semibold text-[#172F27]">
                  {t("loginPage.passwordLabel")}
                </label>
                <div className="relative">
                  <Input
                    id={passwordId}
                    name="password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={mode === "register" ? 8 : 1}
                    maxLength={72}
                    autoComplete={mode === "register" ? "new-password" : "current-password"}
                    enterKeyHint="done"
                    aria-describedby={mode === "register" ? passwordRuleId : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pr-12"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? t("loginPage.hidePassword") : t("loginPage.showPassword")}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-[#485D55] hover:bg-[#EAF2ED] hover:text-[#172F27]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {mode === "register" && (
                  <p id={passwordRuleId} className="text-xs leading-snug text-[#485D55]">
                    {t("loginPage.passwordRule")}
                  </p>
                )}
              </div>

              <Button type="submit" disabled={submitting} size="lg" className="w-full">
                {submitting
                  ? mode === "register"
                    ? t("loginPage.registering")
                    : t("loginPage.signingIn")
                  : mode === "register"
                    ? t("loginPage.registerButton")
                    : t("loginPage.signInButton")}
              </Button>
            </form>

            <div className="flex items-start gap-2 rounded-md border border-[#D5E0DA] bg-[#EAF2ED] px-3 py-2.5 text-xs leading-relaxed text-[#172F27]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
              <span>{t("loginPage.publicBrowseNote")}</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </PageLayout>
  );
}
