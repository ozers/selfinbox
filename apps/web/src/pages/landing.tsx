import { Link } from "react-router-dom"
import { Github, Moon, Sun } from "lucide-react"
import { Brand, EnvelopeArt } from "@/components/brand"
import { useTheme } from "@/lib/theme"

const REPO_URL = "https://github.com/ozers/selfinbox"

const FEATURES = [
  {
    title: "Every domain in one inbox",
    text: "Read, search and answer mail for all your domains and addresses from one screen, or look at one address at a time. A catch-all picks up the ones you never created.",
  },
  {
    title: "You see whether it arrived",
    text: "Each sent email shows if it was delivered, bounced or reported as spam, with the reason the other server gave. Failed mail gets its own folder.",
  },
  {
    title: "Suspicious mail stays put",
    text: "Spam, malware and forged senders go to a spam folder and are never forwarded. Remote images are blocked until you ask, so trackers don't learn that you opened a message.",
  },
  {
    title: "Your server, your data",
    text: "One Node process, one Postgres database and your own AWS account. Amazon SES moves the mail; the messages stay in your bucket and your database.",
  },
]

const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="link">{children}</a>
)

const STEPS: Array<{ title: string; text: React.ReactNode; code?: string }> = [
  {
    title: "Get the basics",
    text: (
      <>
        An <A href="https://aws.amazon.com">AWS account</A>, <A href="https://nodejs.org">Node 22+</A> or Docker, the{" "}
        <A href="https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html">AWS CLI v2</A>, <A href="https://jqlang.org">jq</A>, an empty Postgres
        database, and a domain whose DNS you can edit.
      </>
    ),
    code: "aws configure   # once, with an access key from IAM",
  },
  {
    title: "Clone and install",
    text: "The API and the web app are two small packages.",
    code: `git clone https://github.com/ozers/selfinbox
cd selfinbox
(cd apps/api && npm install)
(cd apps/web && npm install)`,
  },
  {
    title: "Fill in the environment",
    text: "The tables are created on first boot, so the database only has to exist.",
    code: `cp .env.example apps/api/.env
# set at least DATABASE_URL, JWT_SECRET, FROM_EMAIL and AWS_REGION`,
  },
  {
    title: "Provision AWS",
    text: "One script creates the bucket, the notification topics, a user with only the permissions it needs, and the receiving rules. Running it again skips what already exists. It writes the keys into your .env file.",
    code: "APP_URL=https://mail.yourdomain.com ./scripts/setup-aws.sh",
  },
  {
    title: "Create your account and start",
    text: "Public sign-up is off by default, so you make the first account from the command line.",
    code: `npm run create-user
(cd apps/api && npm run dev) &   # API on :3001
(cd apps/web && npm run dev)     # web app on :5173`,
  },
  {
    title: "Add your domain",
    text: "The app shows the exact MX, SPF, DKIM and DMARC records to publish and keeps checking until they're found. Then create an address, and you have email.",
  },
]

const FAQ = [
  {
    q: "What does it cost to run?",
    a: "You pay AWS directly. SES charges about $0.10 per 1,000 emails, and stored mail costs cents per GB. Add whatever you spend on a small server and Postgres.",
  },
  {
    q: "How technical do I need to be?",
    a: "If you can paste terminal commands and add DNS records, you can do this. Plan about an hour the first time, mostly waiting on DNS. You can also hand docs/AI_SETUP.md to a coding agent, which stops only for the steps that need you.",
  },
  {
    q: "Do I have to leave the SES sandbox?",
    a: "Not to receive mail. New AWS accounts can only send to addresses they've verified, up to 200 emails a day. If you want to write to anyone, request production access in the SES console. Approval can take a day, so ask early.",
  },
  {
    q: "Why not Postfix, Mailcow or Stalwart?",
    a: "Those are full mail servers: you look after the IP reputation, blocklists and delivery yourself. Selfinbox leaves that to SES, which means less to run and less to control. If you want to be free of AWS, those are the right tools.",
  },
  {
    q: "Can I forward to Gmail or iCloud?",
    a: "Yes, per address. The destination confirms first, and mail flagged as spam is never forwarded.",
  },
  {
    q: "Can other people use my server?",
    a: "Yes. Each account has its own domains, addresses and mail. Sign-up stays closed until you open it with one setting.",
  },
]

export default function LandingPage() {
  const { theme, toggle } = useTheme()

  return (
    <div className="min-h-dvh">
      <div className="overflow-hidden bg-signal text-signal-foreground">
        <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link to="/"><Brand /></Link>
          <nav aria-label="Main" className="flex items-center gap-4 text-sm font-semibold sm:gap-6">
            <a href="#setup" className="hidden hover:underline sm:inline">Setup</a>
            <a href="#faq" className="hidden hover:underline sm:inline">Questions</a>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:underline"><Github className="h-4 w-4" /> GitHub</a>
            <button type="button" onClick={toggle} aria-label={theme === "dark" ? "Light mode" : "Dark mode"} className="p-1">
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </nav>
        </header>

        <div className="mx-auto grid max-w-6xl items-center gap-6 px-5 pb-32 pt-8 sm:px-8 sm:pb-52 sm:pt-14 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <h1 className="display text-[2.6rem] sm:text-6xl">Email on your own domain, from your own server</h1>
            <p className="mt-5 max-w-lg text-lg leading-relaxed">
              Selfinbox is an open-source inbox that runs on your AWS account. Send and receive as you@yourdomain.com without paying per mailbox.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/demo/inbox" className="inline-flex h-12 items-center rounded-md bg-signal-foreground px-6 font-bold text-white hover:opacity-85">Try the demo</Link>
              <a href="#setup" className="inline-flex h-12 items-center rounded-md border-2 border-signal-foreground px-6 font-bold hover:bg-signal-foreground hover:text-white">Host it yourself</a>
            </div>
          </div>
          <EnvelopeArt className="hidden w-full translate-x-10 scale-125 lg:block" />
        </div>
      </div>

      <main>
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <Link to="/demo/inbox" aria-label="Open the demo" className="-mt-24 block overflow-hidden rounded-lg border border-border shadow-2xl sm:-mt-40">
            <img src="/screenshots/inbox-light.png" alt="The inbox: folders and addresses, a list of emails, and an open email beside it" width={1440} height={900} className="block w-full dark:hidden" />
            <img src="/screenshots/inbox-dark.png" alt="" width={1440} height={900} loading="lazy" className="hidden w-full dark:block" />
          </Link>
        </div>

        <section className="mx-auto grid max-w-6xl gap-x-14 gap-y-12 px-5 py-20 sm:grid-cols-2 sm:px-8 sm:py-28">
          {FEATURES.map((feature) => (
            <div key={feature.title}>
              <h2 className="display text-2xl">{feature.title}</h2>
              <p className="mt-3 max-w-md leading-relaxed text-muted-foreground">{feature.text}</p>
            </div>
          ))}
        </section>

        <section id="setup" className="bg-panel">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
            <h2 className="display text-4xl sm:text-5xl">Running in an afternoon</h2>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted-foreground">
              Six steps, most of them one command. The <A href={`${REPO_URL}/tree/main/docs`}>full guide</A> covers Docker and hosted servers.
            </p>
            <ol className="mt-14 space-y-12">
              {STEPS.map((step, i) => (
                <li key={step.title} className="grid gap-x-12 gap-y-4 lg:grid-cols-[5fr_7fr]">
                  <div className="flex gap-4">
                    <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-signal font-bold text-signal-foreground">{i + 1}</span>
                    <div className="min-w-0 pt-1">
                      <h3 className="display text-xl">{step.title}</h3>
                      <p className="mt-2 leading-relaxed text-muted-foreground">{step.text}</p>
                    </div>
                  </div>
                  {step.code && (
                    <pre className="min-w-0 self-start overflow-x-auto rounded-md bg-[#161616] p-5 font-mono text-[13px] leading-relaxed text-[#f0f0ed]"><code>{step.code}</code></pre>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="faq" className="mx-auto grid max-w-6xl gap-x-14 gap-y-10 px-5 py-20 sm:px-8 sm:py-28 lg:grid-cols-[5fr_7fr]">
          <h2 className="display text-4xl sm:text-5xl">Questions people ask first</h2>
          <div className="divide-y divide-border border-y border-border">
            {FAQ.map(({ q, a }) => (
              <details key={q} className="py-5">
                <summary className="text-lg font-semibold">{q}</summary>
                <p className="mt-3 max-w-2xl leading-relaxed text-muted-foreground">{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="bg-signal text-signal-foreground">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-6 px-5 py-10 sm:px-8">
          <div>
            <Brand />
            <p className="mt-2 text-sm">
              Open source under the MIT license. Built by{" "}
              <a href="https://ozersubasi.com/en?utm_source=selfinbox&utm_medium=footer&utm_campaign=product-footer" target="_blank" rel="author noreferrer" className="font-semibold underline underline-offset-2">Ozer Subasi</a>.
            </p>
          </div>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center gap-2 rounded-md bg-signal-foreground px-6 font-bold text-white hover:opacity-85">
            <Github className="h-4 w-4" /> View on GitHub
          </a>
        </div>
      </footer>
    </div>
  )
}
