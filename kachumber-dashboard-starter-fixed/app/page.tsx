const metrics = ["Orders today", "Revenue today", "Prepaid orders", "COD orders", "Unfulfilled", "Fulfilled", "Cancelled", "Refunded"];
export default function Home() {
  return <main className="shell">
    <header className="top"><div className="brand">KACHUMBER / OPERATIONS</div><div className="pill">Shopify connection pending</div></header>
    <section className="hero"><h1>Order<br/>Control.</h1><p>One place to monitor orders, payments, fulfilment and returns.</p></section>
    <section className="grid">{metrics.map((m)=><article className="card" key={m}><div className="label">{m}</div><div className="value">—</div></article>)}</section>
    <section className="section"><h2>Live order pipeline</h2><div className="notice"><strong>Setup in progress.</strong><br/>This is the dashboard foundation. Shopify data will appear after the secure OAuth connection, database storage and webhook setup are configured. No sample orders are being presented as real data.</div></section>
    <section className="section"><h2>Next integrations</h2><div className="grid"><article className="card"><div className="label">Shopify</div><div className="value" style={{fontSize:20}}>Pending</div></article><article className="card"><div className="label">Unitee</div><div className="value" style={{fontSize:20}}>Not connected</div></article><article className="card"><div className="label">RTO analytics</div><div className="value" style={{fontSize:20}}>Pending data</div></article><article className="card"><div className="label">Sync status</div><div className="value" style={{fontSize:20}}>Not started</div></article></div></section>
  </main>;
}
