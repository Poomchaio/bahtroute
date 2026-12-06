"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GapChart, type GapPoint } from "@/components/GapChart";
import { formatBaht, formatNum, formatPct, formatTime, shortAddr } from "@/lib/format";
import { translator, type Key, type Lang } from "@/lib/i18n";
import { rankOpportunities, type RankedOpportunity } from "@/lib/rank";
import { SOL_MINT } from "@/lib/tokens";
import {
  detectWallets,
  signBase64Tx,
  type BrowserWallet,
  type DetectedWallet,
} from "@/lib/wallet";

type Phase = "idle" | "building" | "signing" | "sending" | "confirming" | "done" | "error";
type WarningCode = "thin-book" | "below-minimum" | "frozen" | "swap-impact" | "check-network";

interface Holding {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  amount: number;
  amountBase: string;
  valueThb: number | null;
  listed: boolean;
}

interface MarketRow {
  symbol: string;
  pair: string;
  name: string;
  mint: string;
  bid: number;
  worldThb: number | null;
  gapPct: number | null;
  spreadPct: number;
  volumeThb?: number;
  deposit?: "solana" | "check" | "no";
}

interface Markets {
  exchange: { id: string; name: string; tradeFeePct: number };
  asOf: string;
  rows: MarketRow[];
}

interface QuoteRoute {
  id: string;
  kind: "direct" | "swap";
  sellSymbol: string;
  sellQty: number;
  sellQtyMin: number;
  sellMint: string;
  sellDecimals: number;
  netThb: number;
  netThbMin: number;
  viable: boolean;
  warnings: WarningCode[];
  tradeUrl: string | null;
  deposit: "solana" | "check" | "no";
  swap: { impactPct: number; quote: unknown } | null;
}

interface Quote {
  token: { mint: string; symbol: string; name: string; decimals: number };
  amount: number;
  worldValueThb: number | null;
  routes: QuoteRoute[];
  bestId: string | null;
  bestCertainId: string | null;
  extraThb: number | null;
  extraPct: number | null;
  asOf: string;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

function warnText(code: WarningCode, route: QuoteRoute, t: ReturnType<typeof translator>, exchange: string) {
  switch (code) {
    case "thin-book":
      return t("warn_thin", { exchange, to: route.sellSymbol });
    case "below-minimum":
      return t("warn_min", { exchange, to: route.sellSymbol });
    case "frozen":
      return t("warn_frozen", { exchange, to: route.sellSymbol });
    case "swap-impact":
      return t("warn_impact", { pct: formatPct(route.swap?.impactPct ?? 0) });
    case "check-network":
      return t("warn_network", { exchange, to: route.sellSymbol });
  }
}

export function App() {
  const [lang, setLang] = useState<Lang>("en");
  const t = useMemo(() => translator(lang), [lang]);

  const [markets, setMarkets] = useState<Markets | null>(null);
  const [marketsError, setMarketsError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const [wallets, setWallets] = useState<DetectedWallet[]>([]);
  const [wallet, setWallet] = useState<BrowserWallet | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [watchOnly, setWatchOnly] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [watchInput, setWatchInput] = useState("");
  const [connecting, setConnecting] = useState(false);

  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [mint, setMint] = useState(SOL_MINT);
  const [customMint, setCustomMint] = useState(false);
  const [amount, setAmount] = useState("100");

  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const workbenchRef = useRef<HTMLElement | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deposit, setDeposit] = useState("");
  const [sendAmount, setSendAmount] = useState("");
  const [swapPhase, setSwapPhase] = useState<Phase>("idle");
  const [sendPhase, setSendPhase] = useState<Phase>("idle");
  const [swapSig, setSwapSig] = useState<string | null>(null);
  const [sendSig, setSendSig] = useState<string | null>(null);
  const [swapOut, setSwapOut] = useState<number | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  const [history, setHistory] = useState<GapPoint[]>([]);
  const [chartSymbol, setChartSymbol] = useState("JUP");

  const exchange = markets?.exchange.name ?? "Bitkub";
  const selected = quote?.routes.find((r) => r.id === selectedId) ?? null;

  const loadMarkets = useCallback(async () => {
    setMarketsError(null);
    try {
      setMarkets(await api<Markets>("/api/markets"));
    } catch (err) {
      setMarketsError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void loadMarkets();
    const id = setInterval(() => void loadMarkets(), 60_000);
    return () => clearInterval(id);
  }, [loadMarkets]);

  useEffect(() => {
    const refresh = () => setWallets(detectWallets());
    refresh();
    window.addEventListener("load", refresh);
    return () => window.removeEventListener("load", refresh);
  }, []);

  useEffect(() => {
    const stored = localStorage.getItem("bahtroute-lang");
    if (stored === "th" || stored === "en") setLang(stored);
  }, []);

  useEffect(() => {
    localStorage.setItem("bahtroute-lang", lang);
  }, [lang]);

  useEffect(() => {
    if (!address) {
      setHoldings([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await api<{ tokens: Holding[] }>(`/api/holdings?address=${address}`);
        if (!cancelled) setHoldings(res.tokens);
      } catch {
        if (!cancelled) setHoldings([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [address]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await api<{ points: GapPoint[] }>(`/api/history?symbol=${chartSymbol}`);
        if (!cancelled) setHistory(res.points);
      } catch {
        if (!cancelled) setHistory([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chartSymbol]);

  async function connectWallet(detected: DetectedWallet) {
    setConnecting(true);
    try {
      const w = detected.get();
      if (!w) throw new Error("Wallet not found");
      const { publicKey } = await w.connect();
      setWallet(w);
      setAddress(publicKey.toBase58());
      setWatchOnly(false);
      setDialogOpen(false);
    } catch (err) {
      setStepError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }

  function watchAddress() {
    const value = watchInput.trim();
    if (value.length < 32) return;
    setWallet(null);
    setAddress(value);
    setWatchOnly(true);
    setDialogOpen(false);
  }

  function disconnect() {
    void wallet?.disconnect?.();
    setWallet(null);
    setAddress(null);
    setWatchOnly(false);
    setHoldings([]);
  }

  const checkRoutes = useCallback(
    async (mintOverride?: string, amountOverride?: string) => {
      const useMint = mintOverride ?? mint;
      const useAmount = amountOverride ?? amount;
      setQuoting(true);
      setQuoteError(null);
      setStepError(null);
      setSwapPhase("idle");
      setSendPhase("idle");
      setSwapSig(null);
      setSendSig(null);
      setSwapOut(null);
      try {
        const q = await api<Quote>(
          `/api/quote?mint=${encodeURIComponent(useMint)}&amount=${encodeURIComponent(useAmount)}`,
        );
        setQuote(q);
        setSelectedId(q.bestCertainId ?? q.bestId);
        setChartSymbol(
          q.token.symbol === "SOL" || q.token.symbol === "USDT" || q.token.symbol === "USDC"
            ? "JUP"
            : q.token.symbol,
        );
        setSendAmount("");
      } catch (err) {
        setQuote(null);
        setQuoteError(err instanceof Error ? err.message : String(err));
      } finally {
        setQuoting(false);
      }
    },
    [mint, amount],
  );

  function pickOpportunity(op: RankedOpportunity) {
    setMint(op.row.mint);
    setCustomMint(false);
    setChartSymbol(op.row.symbol);
    const held = holdings.find((h) => h.mint === op.row.mint);
    const nextAmount = held ? String(Number(held.amount.toPrecision(6))) : amount;
    if (held) setAmount(nextAmount);
    workbenchRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    void checkRoutes(op.row.mint, nextAmount);
  }

  async function waitConfirmed(sig: string, owner?: string, mintAddr?: string) {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const q = new URLSearchParams({ sig });
      if (owner) q.set("owner", owner);
      if (mintAddr) q.set("mint", mintAddr);
      const status = await api<{ state: string; received: number | null; error: string | null }>(
        `/api/tx/status?${q}`,
      );
      if (status.state === "confirmed") return status;
      if (status.state === "failed") throw new Error(status.error || "Transaction failed");
      await new Promise((r) => setTimeout(r, 1500));
    }
    throw new Error(t("timedOut"));
  }

  async function runSwap() {
    if (!wallet || !address || !selected?.swap || watchOnly) return;
    setStepError(null);
    setSwapPhase("building");
    try {
      const built = await api<{ transaction: string; simulation: { ok: boolean; error: string | null } }>(
        "/api/tx/swap",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ user: address, quote: selected.swap.quote }),
        },
      );
      if (!built.simulation.ok) {
        throw new Error(t("dryRunFailed", { error: built.simulation.error ?? "?" }));
      }
      setSwapPhase("signing");
      let signed: string;
      try {
        signed = await signBase64Tx(wallet, built.transaction);
      } catch {
        throw new Error(t("walletRejected"));
      }
      setSwapPhase("sending");
      const { signature } = await api<{ signature: string }>("/api/tx/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ transaction: signed }),
      });
      setSwapSig(signature);
      setSwapPhase("confirming");
      const status = await waitConfirmed(signature, address, selected.sellMint);
      setSwapOut(status.received);
      if (status.received && status.received > 0) {
        setSendAmount(String(Number(status.received.toFixed(selected.sellDecimals))));
      } else {
        setSendAmount(String(selected.sellQtyMin));
      }
      setSwapPhase("done");
    } catch (err) {
      setSwapPhase("error");
      setStepError(err instanceof Error ? err.message : String(err));
    }
  }

  async function runSend() {
    if (!wallet || !address || !selected || watchOnly) return;
    setStepError(null);
    setSendPhase("building");
    try {
      const built = await api<{ transaction: string; simulation: { ok: boolean; error: string | null } }>(
        "/api/tx/transfer",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            from: address,
            to: deposit.trim(),
            mint: selected.sellMint,
            amount: sendAmount || String(selected.sellQtyMin),
          }),
        },
      );
      if (!built.simulation.ok) {
        throw new Error(t("dryRunFailed", { error: built.simulation.error ?? "?" }));
      }
      setSendPhase("signing");
      let signed: string;
      try {
        signed = await signBase64Tx(wallet, built.transaction);
      } catch {
        throw new Error(t("walletRejected"));
      }
      setSendPhase("sending");
      const { signature } = await api<{ signature: string }>("/api/tx/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ transaction: signed }),
      });
      setSendSig(signature);
      setSendPhase("confirming");
      await waitConfirmed(signature);
      setSendPhase("done");
    } catch (err) {
      setSendPhase("error");
      setStepError(err instanceof Error ? err.message : String(err));
    }
  }

  const best = quote?.routes.find((r) => r.id === quote.bestId) ?? null;
  const certain = quote?.routes.find((r) => r.id === quote.bestCertainId) ?? null;
  const ranked = useMemo(() => (markets ? rankOpportunities(markets.rows) : []), [markets]);
  const topOpp = ranked[0] ?? null;
  const rankRows = showAll ? ranked : ranked.slice(0, 12);
  const boardRows = markets ? (showAll ? markets.rows : markets.rows.slice(0, 12)) : [];
  const listedHoldings = holdings.filter((h) => h.listed);
  const phaseLabel = (p: Phase): Key | null => {
    if (p === "building") return "phase_building";
    if (p === "signing") return "phase_signing";
    if (p === "sending") return "phase_sending";
    if (p === "confirming") return "phase_confirming";
    return null;
  };

  const heroFromQuote = best?.viable === true;
  const heroFromRank = !heroFromQuote && topOpp != null;

  return (
    <>
      <header className="shell nav">
        <a className="wordmark" href="/">
          BahtRoute
        </a>
        <div className="nav__actions">
          <button
            type="button"
            className="btn btn--lang"
            aria-label={t("switchLabel")}
            onClick={() => setLang(lang === "en" ? "th" : "en")}
          >
            {t("switchTo")}
          </button>
          {address ? (
            <>
              <span className="hero__meta" style={{ margin: 0 }}>
                {watchOnly ? t("viewing") : ""} {shortAddr(address)}
              </span>
              <button type="button" className="btn btn--ghost" onClick={disconnect}>
                {t("disconnect")}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn--fill" onClick={() => setDialogOpen(true)}>
              {connecting ? t("connecting") : t("connect")}
            </button>
          )}
        </div>
      </header>

      <main className="shell">
        <section className="hero">
          <p className="hero__lede">{t("lede", { exchange })}</p>

          {heroFromQuote ? (
            <>
              <p className="hero__figure tnum" aria-live="polite">
                {formatBaht(best!.netThb, lang, 0)}
              </p>
              <span className="hero__unit">{t("baht")}</span>
              <p className="hero__qualifier">
                {best!.kind === "swap"
                  ? t("toBankSwap", {
                      from: quote!.token.symbol,
                      to: best!.sellSymbol,
                      exchange,
                    })
                  : t("toBankDirect", { from: quote!.token.symbol, exchange })}
              </p>
              {quote?.extraThb != null && quote.extraPct != null ? (
                <p className="hero__extra tnum">
                  {quote.extraThb > 1
                    ? t("extraOverDirect", {
                        amount: formatBaht(quote.extraThb, lang, 0),
                        pct: formatPct(quote.extraPct),
                        from: quote.token.symbol,
                        exchange,
                      })
                    : t("directIsBest", { from: quote.token.symbol })}
                </p>
              ) : quote && !quote.routes.some((r) => r.kind === "direct") ? (
                <p className="hero__extra">{t("notListed", { exchange, from: quote.token.symbol })}</p>
              ) : null}
              {certain && best && best.id !== certain.id ? (
                <p className="hero__warn">
                  {t("certainNote", {
                    exchange,
                    to: best.sellSymbol,
                    alt: certain.sellSymbol,
                    amount: formatBaht(certain.netThb, lang, 0),
                  })}
                </p>
              ) : null}
              {quote?.worldValueThb != null ? (
                <p className="hero__meta">
                  {t("worldValue", { amount: formatBaht(quote.worldValueThb, lang, 0) })}
                </p>
              ) : null}
              {quote ? (
                <p className="hero__meta">{t("pricedAt", { time: formatTime(quote.asOf, lang) })}</p>
              ) : null}
            </>
          ) : quote && !best ? (
            <>
              <p className="hero__figure tnum">—</p>
              <p className="hero__qualifier">{t("noRoute")}</p>
            </>
          ) : heroFromRank && topOpp.edgePct > 0.05 ? (
            <>
              <p className="hero__figure tnum" aria-live="polite">
                {formatPct(topOpp.edgePct)}
              </p>
              <span className="hero__unit">{t("rankHeroUnit")}</span>
              <p className="hero__qualifier">
                {t("rankHeroSwap", {
                  from: topOpp.row.symbol,
                  to: topOpp.sellSymbol,
                  exchange,
                })}
              </p>
              {markets ? (
                <p className="hero__meta">{t("pricedAt", { time: formatTime(markets.asOf, lang) })}</p>
              ) : null}
            </>
          ) : heroFromRank ? (
            <>
              <p className="hero__figure tnum" aria-live="polite">
                {formatPct(topOpp.effectiveGapPct)}
              </p>
              <span className="hero__unit">{t("rankHeroUnitGap")}</span>
              <p className="hero__qualifier">
                {t("rankHeroDirect", { from: topOpp.row.symbol, exchange })}
              </p>
              {markets ? (
                <p className="hero__meta">{t("pricedAt", { time: formatTime(markets.asOf, lang) })}</p>
              ) : null}
            </>
          ) : (
            <>
              <p className="hero__figure tnum">—</p>
              <span className="hero__unit">{t("baht")}</span>
              <p className="hero__qualifier">{t("emptyTitle", { exchange })}</p>
              <p className="hero__meta">{t("emptyBody")}</p>
            </>
          )}
        </section>

        <section className="section rank">
          <div className="section__head">
            <h2 className="section__title">{t("rankTitle")}</h2>
            <p className="section__note">
              {t("rankNote", { exchange, bridges: "USDT / USDC / SOL" })}
            </p>
            {marketsError ? (
              <p className="error">
                {marketsError}{" "}
                <button type="button" className="btn btn--ghost" onClick={() => void loadMarkets()}>
                  {t("retry")}
                </button>
              </p>
            ) : null}
            {!markets && !marketsError ? <p className="field__help">{t("loadingMarkets")}</p> : null}
          </div>

          {ranked.length ? (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("colRank")}</th>
                      <th>{t("colToken")}</th>
                      <th>{t("colBestRoute")}</th>
                      <th>{t("colEdge")}</th>
                      <th>{t("colTokenGap")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankRows.map((op, i) => (
                      <tr
                        key={op.row.mint}
                        className={op.edgePct > 0.05 ? "is-best" : undefined}
                      >
                        <td className="tnum">{i + 1}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn--ghost"
                            onClick={() => pickOpportunity(op)}
                          >
                            {op.row.symbol}
                          </button>
                        </td>
                        <td>
                          {op.action === "swap"
                            ? t("routeTipSwap", { to: op.sellSymbol })
                            : t("routeTipDirect", { from: op.row.symbol })}
                          {op.checkDeposit ? (
                            <div className="field__help">
                              {t("warn_network", { exchange, to: op.sellSymbol })}
                            </div>
                          ) : null}
                        </td>
                        <td className={`tnum ${op.edgePct > 0.05 ? "gap-pos" : ""}`}>
                          {op.edgePct > 0.05 ? formatPct(op.edgePct) : t("same")}
                        </td>
                        <td
                          className={`tnum ${(op.row.gapPct ?? 0) >= 0 ? "gap-pos" : "gap-neg"}`}
                        >
                          {op.row.gapPct == null ? "—" : formatPct(op.row.gapPct)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {ranked.length > 12 ? (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setShowAll((v) => !v)}
                  style={{ marginTop: "1rem" }}
                >
                  {showAll ? t("showFewer") : t("showAll", { count: ranked.length })}
                </button>
              ) : null}
            </>
          ) : null}
        </section>

        <section className="workbench" ref={workbenchRef} id="routes">
          <form
            className="panel"
            onSubmit={(e) => {
              e.preventDefault();
              void checkRoutes();
            }}
          >
            <h2 className="panel__title">{t("check")}</h2>

            <div className="field">
              <span className="field__label">{t("token")}</span>
              {listedHoldings.length > 0 ? (
                <div className="chip-row" role="group" aria-label={t("inWallet")}>
                  {listedHoldings.slice(0, 8).map((h) => (
                    <button
                      key={h.mint}
                      type="button"
                      className="chip"
                      aria-pressed={mint === h.mint && !customMint}
                      onClick={() => {
                        setMint(h.mint);
                        setCustomMint(false);
                        setAmount(String(Number(h.amount.toPrecision(6))));
                      }}
                    >
                      {h.symbol}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={customMint}
                    onClick={() => setCustomMint(true)}
                  >
                    {t("otherToken")}
                  </button>
                </div>
              ) : null}

              {customMint || !markets?.rows.length ? (
                <>
                  <label className="field__label" htmlFor="mint">
                    {t("mintLabel")}
                  </label>
                  <input
                    id="mint"
                    className="input"
                    value={mint}
                    onChange={(e) => {
                      setMint(e.target.value.trim());
                      setCustomMint(true);
                    }}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <p className="field__help">{t("mintHelp")}</p>
                  {markets?.rows.length ? (
                    <button type="button" className="btn btn--ghost" onClick={() => setCustomMint(false)}>
                      {t("onExchange", { exchange })}
                    </button>
                  ) : null}
                </>
              ) : (
                <>
                  <select
                    className="select"
                    value={markets.rows.some((r) => r.mint === mint) ? mint : markets.rows[0]!.mint}
                    onChange={(e) => {
                      setMint(e.target.value);
                      setCustomMint(false);
                    }}
                    aria-label={t("onExchange", { exchange })}
                  >
                    {markets.rows.slice(0, 40).map((r) => (
                      <option key={r.mint} value={r.mint}>
                        {r.symbol} — {r.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={() => setCustomMint(true)}
                  >
                    {t("otherToken")}
                  </button>
                </>
              )}
            </div>

            <div className="field-row">
              <div className="field">
                <label className="field__label" htmlFor="amount">
                  {t("amount")}
                </label>
                <input
                  id="amount"
                  className="input tnum"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
                {holdings.find((h) => h.mint === mint) ? (
                  <p className="field__help">
                    {t("balance", {
                      amount: formatNum(holdings.find((h) => h.mint === mint)!.amount, lang, 4),
                      symbol: holdings.find((h) => h.mint === mint)!.symbol,
                    })}{" "}
                    <button
                      type="button"
                      className="btn btn--ghost"
                      onClick={() => {
                        const h = holdings.find((x) => x.mint === mint);
                        if (h) setAmount(String(Number(h.amount.toPrecision(8))));
                      }}
                    >
                      {t("useAll")}
                    </button>
                  </p>
                ) : null}
              </div>
            </div>

            <button type="submit" className="btn btn--fill" disabled={quoting}>
              {quoting ? t("checking") : t("check")}
            </button>
            {quoteError ? <p className="error">{quoteError}</p> : null}
          </form>

          <div className="panel">
            <h2 className="panel__title">{t("routesTitle")}</h2>
            <p className="field__help">
              {t("routesNote", { exchange, fee: markets?.exchange.tradeFeePct ?? 0.25 })}
            </p>

            {quote ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("colRoute")}</th>
                      <th>{t("colArrives", { exchange })}</th>
                      <th>{t("colBaht")}</th>
                      <th>{t("colDiff")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quote.routes.map((r) => {
                      const diff = best && r.viable ? r.netThb - best.netThb : null;
                      return (
                        <tr
                          key={r.id}
                          className={[
                            r.id === selectedId ? "is-best" : "",
                            r.viable ? "" : "is-dead",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                        >
                          <td>
                            <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start" }}>
                              <input
                                type="radio"
                                name="route"
                                checked={r.id === selectedId}
                                disabled={!r.viable}
                                onChange={() => setSelectedId(r.id)}
                              />
                              <span>
                                {r.kind === "direct"
                                  ? t("routeDirect", { from: quote.token.symbol })
                                  : t("routeSwap", { to: r.sellSymbol })}
                                {r.id === quote.bestId ? <span className="badge">{t("best")}</span> : null}
                                {r.warnings.length ? (
                                  <ul className="warn-list">
                                    {r.warnings.map((w) => (
                                      <li key={w}>{warnText(w, r, t, exchange)}</li>
                                    ))}
                                  </ul>
                                ) : null}
                              </span>
                            </label>
                          </td>
                          <td className="tnum">
                            {formatNum(r.sellQty, lang, 4)} {r.sellSymbol}
                          </td>
                          <td className="tnum">
                            {formatBaht(r.netThb, lang, 2)}
                            {r.kind === "swap" && Math.abs(r.netThb - r.netThbMin) > 1 ? (
                              <div className="field__help">
                                {t("atLeast", { amount: formatBaht(r.netThbMin, lang, 2) })}
                              </div>
                            ) : null}
                          </td>
                          <td className="tnum">
                            {diff == null || !r.viable
                              ? t("same")
                              : diff === 0
                                ? t("same")
                                : formatBaht(diff, lang, 0)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="field__help">{t("emptyBody")}</p>
            )}

            {selected?.viable ? (
              <div className="steps">
                <h3 className="panel__title">{t("stepsTitle")}</h3>

                {selected.kind === "swap" && selected.swap ? (
                  <div className="step">
                    <div className="step__head">
                      <span className="step__n">01</span>
                      <h4 className="step__title">
                        {t("stepSwapTitle", {
                          amount: formatNum(quote!.amount, lang, 4),
                          from: quote!.token.symbol,
                          to: selected.sellSymbol,
                        })}
                      </h4>
                    </div>
                    <p className="step__body">
                      {t("stepSwapBody", {
                        out: formatNum(selected.sellQty, lang, 4),
                        min: formatNum(selected.sellQtyMin, lang, 4),
                        to: selected.sellSymbol,
                      })}
                    </p>
                    {swapPhase === "done" ? (
                      <p className="step__done">
                        {t("stepSwapDone", {
                          amount: formatNum(swapOut ?? selected.sellQty, lang, 4),
                          to: selected.sellSymbol,
                        })}
                        {swapSig ? (
                          <>
                            {" "}
                            <a
                              href={`https://solscan.io/tx/${swapSig}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {t("viewTx")}
                            </a>
                          </>
                        ) : null}
                      </p>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--fill"
                        disabled={!wallet || watchOnly || swapPhase !== "idle"}
                        onClick={() => void runSwap()}
                      >
                        {phaseLabel(swapPhase) ? t(phaseLabel(swapPhase)!) : t("stepSwapButton")}
                      </button>
                    )}
                    {!wallet ? <p className="field__help">{t("needWallet")}</p> : null}
                    {watchOnly ? (
                      <p className="field__help">{t("readOnly", { address: shortAddr(address!) })}</p>
                    ) : null}
                  </div>
                ) : null}

                <div className="step">
                  <div className="step__head">
                    <span className="step__n">{selected.kind === "swap" ? "02" : "01"}</span>
                    <h4 className="step__title">
                      {t("stepSendTitle", { to: selected.sellSymbol, exchange })}
                    </h4>
                  </div>
                  <p className="step__body">{t("stepSendBody", { exchange, to: selected.sellSymbol })}</p>
                  <p className="error" style={{ color: "var(--color-warn)" }}>
                    {t("sendWarning", { exchange })}
                  </p>
                  <div className="field">
                    <label className="field__label" htmlFor="deposit">
                      {t("depositLabel", { exchange, to: selected.sellSymbol })}
                    </label>
                    <input
                      id="deposit"
                      className="input"
                      value={deposit}
                      onChange={(e) => setDeposit(e.target.value)}
                      placeholder={t("depositPlaceholder")}
                      spellCheck={false}
                      autoComplete="off"
                    />
                  </div>
                  {selected.kind === "swap" ? (
                    <div className="field">
                      <label className="field__label" htmlFor="sendAmount">
                        {t("sendAmountLabel", { to: selected.sellSymbol })}
                      </label>
                      <input
                        id="sendAmount"
                        className="input tnum"
                        value={sendAmount}
                        onChange={(e) => setSendAmount(e.target.value)}
                        disabled={swapPhase !== "done"}
                      />
                      {swapPhase !== "done" ? <p className="field__help">{t("needSwapFirst")}</p> : null}
                    </div>
                  ) : null}
                  {sendPhase === "done" ? (
                    <p className="step__done">
                      {t("stepSendDone", { exchange })}
                      {sendSig ? (
                        <>
                          {" "}
                          <a href={`https://solscan.io/tx/${sendSig}`} target="_blank" rel="noreferrer">
                            {t("viewTx")}
                          </a>
                        </>
                      ) : null}
                    </p>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--fill"
                      disabled={
                        !wallet ||
                        watchOnly ||
                        !deposit.trim() ||
                        sendPhase !== "idle" ||
                        (selected.kind === "swap" && swapPhase !== "done")
                      }
                      onClick={() => void runSend()}
                    >
                      {phaseLabel(sendPhase)
                        ? t(phaseLabel(sendPhase)!)
                        : t("stepSendButton", { exchange })}
                    </button>
                  )}
                </div>

                <div className="step">
                  <div className="step__head">
                    <span className="step__n">{selected.kind === "swap" ? "03" : "02"}</span>
                    <h4 className="step__title">
                      {t("stepSellTitle", { to: selected.sellSymbol, exchange })}
                    </h4>
                  </div>
                  <p className="step__body">
                    {t("stepSellBody", {
                      to: selected.sellSymbol,
                      exchange,
                      amount: formatBaht(selected.netThb, lang, 0),
                    })}
                  </p>
                  {selected.tradeUrl ? (
                    <a className="btn" href={selected.tradeUrl} target="_blank" rel="noreferrer">
                      {t("openMarket", { to: selected.sellSymbol, exchange })}
                    </a>
                  ) : null}
                </div>

                {stepError ? <p className="error">{stepError}</p> : null}
              </div>
            ) : null}
          </div>
        </section>

        <section className="section">
          <div className="section__head">
            <h2 className="section__title">{t("boardTitle", { exchange })}</h2>
            <p className="section__note">{t("boardNote", { exchange })}</p>
            {marketsError ? (
              <p className="error">
                {marketsError}{" "}
                <button type="button" className="btn btn--ghost" onClick={() => void loadMarkets()}>
                  {t("retry")}
                </button>
              </p>
            ) : null}
            {!markets && !marketsError ? <p className="field__help">{t("loadingMarkets")}</p> : null}
          </div>

          {markets ? (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("colToken")}</th>
                      <th>{t("colBid", { exchange })}</th>
                      <th>{t("colWorld")}</th>
                      <th>{t("colGap")}</th>
                      <th>{t("colSpread")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {boardRows.map((r) => (
                      <tr key={r.pair}>
                        <td>
                          <button
                            type="button"
                            className="btn btn--ghost"
                            onClick={() => {
                              setMint(r.mint);
                              setCustomMint(false);
                              setChartSymbol(r.symbol);
                            }}
                          >
                            {r.symbol}
                          </button>
                        </td>
                        <td className="tnum">{formatNum(r.bid, lang, r.bid < 1 ? 6 : 2)}</td>
                        <td className="tnum">
                          {r.worldThb == null ? "—" : formatNum(r.worldThb, lang, r.worldThb < 1 ? 6 : 2)}
                        </td>
                        <td className={`tnum ${r.gapPct != null && r.gapPct >= 0 ? "gap-pos" : "gap-neg"}`}>
                          {r.gapPct == null ? "—" : formatPct(r.gapPct)}
                        </td>
                        <td className="tnum">{formatPct(r.spreadPct).replace("+", "")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {markets.rows.length > 12 ? (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setShowAll((v) => !v)}
                  style={{ marginTop: "1rem" }}
                >
                  {showAll ? t("showFewer") : t("showAll", { count: markets.rows.length })}
                </button>
              ) : null}
            </>
          ) : null}

          <div style={{ marginTop: "var(--space-2xl)" }}>
            <div className="section__head">
              <h3 className="section__title">{t("chartTitle", { symbol: chartSymbol })}</h3>
            </div>
            <GapChart symbol={chartSymbol} points={history} t={t} />
          </div>
        </section>
      </main>

      <footer className="shell foot">
        <p className="foot__copy">
          {t("colophon", { coingecko: "CoinGecko" }).split("CoinGecko").map((part, i, arr) =>
            i < arr.length - 1 ? (
              <span key={i}>
                {part}
                <a href="https://www.coingecko.com/" target="_blank" rel="noreferrer">
                  CoinGecko
                </a>
              </span>
            ) : (
              <span key={i}>{part}</span>
            ),
          )}
        </p>
      </footer>

      {dialogOpen ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setDialogOpen(false)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="wallet-dialog-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="wallet-dialog-title" className="modal__title">
              {t("dialogTitle")}
            </h2>
            <div className="wallet-list">
              {wallets.length === 0 ? <p className="field__help">{t("dialogNone")}</p> : null}
              {wallets.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className="btn"
                  disabled={connecting}
                  onClick={() => void connectWallet(w)}
                >
                  {w.name}
                </button>
              ))}
            </div>
            <div className="field">
              <label className="field__label" htmlFor="watch">
                {t("watchLabel")}
              </label>
              <input
                id="watch"
                className="input"
                value={watchInput}
                onChange={(e) => setWatchInput(e.target.value)}
                placeholder={t("watchPlaceholder")}
                spellCheck={false}
              />
              <button type="button" className="btn" onClick={watchAddress}>
                {t("watchButton")}
              </button>
            </div>
            <button type="button" className="btn btn--ghost" onClick={() => setDialogOpen(false)}>
              {t("close")}
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
