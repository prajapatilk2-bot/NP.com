"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { CONSENT_EVENT, getConsent } from "@/lib/consent";
import { fbqPageView, flushPixelQueue, GOOGLE_ADS_ID, gtagEvent, pintrkPage, PINTEREST_PIXEL_ID, pixelsStillLoading, resolvePixelId, TIKTOK_PIXEL_ID, ttqPage } from "@/lib/pixels";

/**
 * Ad / analytics pixels. Rendered after the page inside <Suspense>, every script uses strategy="lazyOnload" (after the load event,
 * never in the critical path), only with consent, and only for pixels whose NEXT_PUBLIC_* id is set. Razorpay is NOT loaded here.
 * The first page view is fired by each snippet itself; route changes fire from the effect below.
 */
interface ScriptsLoaderProps {
  nonce?: string;
  ga4Id?: string; gtmId?: string; fbPixelId?: string; hotjarId?: string; clarityId?: string;
}
export function ScriptsLoader({ nonce, ga4Id, gtmId, fbPixelId, hotjarId, clarityId }: ScriptsLoaderProps) {
  // Admin Settings win; the NEXT_PUBLIC_* build-time ids are the fallback.
  const effectiveGa4 = resolvePixelId(ga4Id, process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID);
  const effectiveGtm = resolvePixelId(gtmId, undefined);
  const effectiveFb = resolvePixelId(fbPixelId, process.env.NEXT_PUBLIC_META_PIXEL_ID);
  const effectiveHotjar = /^\d{3,12}$/.test(resolvePixelId(hotjarId, undefined)) ? resolvePixelId(hotjarId, undefined) : ""; // numeric: it is interpolated unquoted
  const effectiveClarity = resolvePixelId(clarityId, undefined);
  const pathname = usePathname();
  const first = useRef(true);
  const [analytics, setAnalytics] = useState(false); // false on the server and first paint; set from localStorage after mount
  useEffect(() => {
    setAnalytics(getConsent().analytics);
    const on = () => setAnalytics(getConsent().analytics);
    window.addEventListener(CONSENT_EVENT, on);
    return () => window.removeEventListener(CONSENT_EVENT, on);
  }, []);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    fbqPageView();
    gtagEvent("page_view", { page_path: pathname, page_location: window.location.href });
    ttqPage();
    pintrkPage();
  }, [pathname]);

  // Replays events that fired before the lazy-loaded snippets existed (onReady below is the fast path; this poll is the safety net).
  useEffect(() => {
    const started = Date.now();
    const t = setInterval(() => {
      flushPixelQueue();
      if (!pixelsStillLoading() || Date.now() - started > 30_000) clearInterval(t); // blocked / failed pixels are given up on after 30s
    }, 500);
    return () => clearInterval(t);
  }, []);

  if (!analytics) return null; // pixel scripts only exist once the visitor has accepted Analytics & Performance
  const gtagId = effectiveGa4 || GOOGLE_ADS_ID;
  return (
    <>
      {effectiveFb && (
        <Script nonce={nonce} id="meta-pixel" strategy="lazyOnload" onReady={flushPixelQueue}>{`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${effectiveFb}');fbq('track','PageView');`}</Script>
      )}
      {gtagId && (
        <>
          <Script nonce={nonce} id="gtag-src" src={`https://www.googletagmanager.com/gtag/js?id=${gtagId}`} strategy="lazyOnload" />
          <Script nonce={nonce} id="gtag-init" strategy="lazyOnload" onReady={flushPixelQueue}>{`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}window.gtag=gtag;gtag('js',new Date());${effectiveGa4 ? `gtag('config','${effectiveGa4}',{send_page_view:false});` : ""}${GOOGLE_ADS_ID ? `gtag('config','${GOOGLE_ADS_ID}');` : ""}${effectiveGa4 ? `gtag('event','page_view',{page_path:location.pathname,page_location:location.href});` : ""}`}</Script>
        </>
      )}
      {effectiveGtm && (
        <Script nonce={nonce} id="gtm-init" strategy="lazyOnload">{
          `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${effectiveGtm}');`
        }</Script>
      )}
      {effectiveHotjar && (
        <Script nonce={nonce} id="hotjar" strategy="lazyOnload">{
          `(function(h,o,t,j,a,r){h.hj=h.hj||function(){(h.hj.q=h.hj.q||[]).push(arguments)};h._hjSettings={hjid:${effectiveHotjar},hjsv:6};a=o.getElementsByTagName('head')[0];r=o.createElement('script');r.async=1;r.src=t+h._hjSettings.hjid+j+h._hjSettings.hjsv;a.appendChild(r);})(window,document,'https://static.hotjar.com/c/hotjar-','.js?sv=');`
        }</Script>
      )}
      {effectiveClarity && (
        <Script nonce={nonce} id="clarity" strategy="lazyOnload">{
          `(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${effectiveClarity}");`
        }</Script>
      )}
      {TIKTOK_PIXEL_ID && (
        <Script nonce={nonce} id="tiktok-pixel" strategy="lazyOnload" onReady={flushPixelQueue}>{`!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=i,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};var o=document.createElement("script");o.type="text/javascript",o.async=!0,o.src=i+"?sdkid="+e+"&lib="+t;var a=document.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};ttq.load('${TIKTOK_PIXEL_ID}');ttq.page();}(window,document,'ttq');`}</Script>
      )}
      {PINTEREST_PIXEL_ID && (
        <Script nonce={nonce} id="pinterest-tag" strategy="lazyOnload" onReady={flushPixelQueue}>{`!function(e){if(!window.pintrk){window.pintrk=function(){window.pintrk.queue.push(Array.prototype.slice.call(arguments))};var n=window.pintrk;n.queue=[],n.version="3.0";var t=document.createElement("script");t.async=!0,t.src=e;var r=document.getElementsByTagName("script")[0];r.parentNode.insertBefore(t,r)}}("https://s.pinimg.com/ct/core.js");pintrk('load','${PINTEREST_PIXEL_ID}');pintrk('page');`}</Script>
      )}
    </>
  );
}
