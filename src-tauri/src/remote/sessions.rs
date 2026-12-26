use super::transport::Gate;
use super::*;
use sha2::{Digest, Sha256};
use std::{
    net::{Shutdown, TcpStream},
    sync::OnceLock,
};
use zeroize::Zeroizing;

const DEVICES: usize = 4;
const HISTORY: usize = 4;
const HOST_SECONDS: u64 = 3600;
const SESSION_SECONDS: u64 = 1800;
const PAIR_SECONDS: u64 = 180;

#[derive(Clone, Copy)]
pub(super) struct Deadline {
    pub at: i64,
    instant: Instant,
}

impl Deadline {
    fn after(seconds: u64) -> Self {
        Self {
            at: now() + seconds as i64 * 1000,
            instant: Instant::now() + Duration::from_secs(seconds),
        }
    }

    fn bound(self, seconds: u64) -> Self {
        let next = Self::after(seconds);
        Self {
            at: self.at.min(next.at),
            instant: self.instant.min(next.instant),
        }
    }

    pub fn over(self) -> bool {
        Instant::now() >= self.instant || now() >= self.at
    }
}

#[derive(Default)]
pub(super) struct Log(VecDeque<(String, Value)>);

impl Log {
    pub fn add(&mut self, project: &str, ip: Ipv4Addr, event: &'static str) {
        if self.0.len() >= 128 {
            self.0.pop_front();
        }
        self.0.push_back((
            project.into(),
            json!({"at":now(), "event":event, "ip":ip.to_string()}),
        ));
    }

    pub fn view(&self, project: &str) -> Value {
        Value::Array(
            self.0
                .iter()
                .rev()
                .filter(|(p, _)| p == project)
                .map(|(_, record)| record.clone())
                .collect(),
        )
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Debug)]
#[serde(rename_all = "lowercase")]
pub(super) enum Scope {
    Status,
    Chat,
    Queue,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Debug)]
#[serde(rename_all = "lowercase")]
pub(super) enum Kind {
    Chat,
    Pause,
    Resume,
}

impl Kind {
    fn scope(self) -> Scope {
        if self == Self::Chat {
            Scope::Chat
        } else {
            Scope::Queue
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Pair {
    pub code: String,
    pub label: String,
    pub scopes: Vec<Scope>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Propose {
    pub kind: Kind,
    pub text: String,
}

pub(super) enum Action {
    Pair(Pair),
    State,
    Propose(Propose),
    Disconnect,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Fault {
    Bad,
    Auth,
    Forbidden,
    Missing,
    Busy,
    Rate,
    Closed,
}

pub(super) type Api<T> = std::result::Result<T, Fault>;

fn random<const N: usize>() -> Result<String> {
    use std::fmt::Write;
    let mut bytes = Zeroizing::new([0u8; N]);
    getrandom::fill(&mut bytes[..]).map_err(|_| anyhow::anyhow!(START))?;
    let mut value = String::with_capacity(N * 2);
    for byte in bytes.iter() {
        write!(&mut value, "{byte:02x}")?;
    }
    Ok(value)
}

fn digest(secret: &str) -> [u8; 32] {
    Sha256::digest(secret.as_bytes()).into()
}

fn hex(s: &str, n: usize) -> bool {
    s.len() == n
        && s.bytes()
            .all(|v| v.is_ascii_digit() || (b'a'..=b'f').contains(&v))
}

fn valid_scopes(scopes: &[Scope]) -> bool {
    (1..=3).contains(&scopes.len())
        && scopes
            .iter()
            .enumerate()
            .all(|(i, v)| !scopes[..i].contains(v))
}

fn valid_label(label: &str) -> bool {
    static LABEL: OnceLock<regex::Regex> = OnceLock::new();
    label.trim() == label
        && (1..=40).contains(&label.chars().count())
        && LABEL
            .get_or_init(|| {
                regex::Regex::new(r"\A[\p{L}\p{N} ._-]+\z").expect("fixed label pattern")
            })
            .is_match(label)
}

pub(super) fn safe_text(text: &str, response: bool) -> bool {
    static FORMAT: OnceLock<regex::Regex> = OnceLock::new();
    !text.trim().is_empty()
        && !FORMAT
            .get_or_init(|| regex::Regex::new(r"\p{Cf}").expect("fixed format pattern"))
            .is_match(text)
        && text
            .chars()
            .all(|c| !c.is_control() || c == '\n' || (response && matches!(c, '\r' | '\t')))
}

struct Invitation {
    hash: [u8; 32],
    expires: Deadline,
}

#[derive(Clone)]
pub(super) struct Dispatch {
    pub id: String,
    pub chat: String,
    pub message: String,
}

pub(super) enum Phase {
    Pending,
    Running(Dispatch),
    Review(String),
    Done(Option<String>),
    Rejected,
    Failed,
}

pub(super) struct Proposal {
    pub id: String,
    pub kind: Kind,
    pub text: String,
    pub phase: Phase,
}

impl Proposal {
    fn active(&self) -> bool {
        matches!(
            self.phase,
            Phase::Pending | Phase::Running(_) | Phase::Review(_)
        )
    }

    fn mobile(&self) -> Value {
        let status = match &self.phase {
            Phase::Pending => "pending",
            Phase::Running(_) | Phase::Review(_) => "running",
            Phase::Done(_) => "done",
            Phase::Rejected => "rejected",
            Phase::Failed => "failed",
        };
        let mut item = json!({"id":self.id,"kind":self.kind,"state":status});
        if let Phase::Done(Some(text)) = &self.phase {
            item["reply"] = json!(text);
        }
        item
    }
}

pub(super) struct Device {
    id: String,
    label: String,
    pub ip: Ipv4Addr,
    token_hash: [u8; 32],
    scopes: Vec<Scope>,
    approved: bool,
    expires: Deadline,
    last_proposal: Option<Instant>,
    pub proposals: VecDeque<Proposal>,
    // Close only streams already authenticated for this exact device.
    streams: Vec<Weak<TcpStream>>,
}

impl Drop for Device {
    fn drop(&mut self) {
        for socket in self.streams.iter().filter_map(Weak::upgrade) {
            let _ = socket.shutdown(Shutdown::Both);
        }
    }
}

impl Device {
    fn track(&mut self, socket: Option<&Arc<TcpStream>>) {
        self.streams.retain(|v| v.strong_count() > 0);
        if let Some(socket) = socket {
            self.streams.push(Arc::downgrade(socket));
        }
    }

    fn status(&self) -> &'static str {
        if self.approved {
            "connected"
        } else {
            "pending"
        }
    }

    fn mobile(&self, summary: &Value) -> Value {
        let mut output = json!({"id":self.id,"state":self.status(),"expires":self.expires.at,
            "scopes":[],"summary":null,"requests":[]});
        if self.approved {
            output["scopes"] = json!(self.scopes);
            if self.scopes.contains(&Scope::Status) {
                output["summary"] = summary.clone();
            }
            output["requests"] =
                Value::Array(self.proposals.iter().map(Proposal::mobile).collect());
        }
        output
    }

    fn host_view(&self, pending: &mut Vec<Value>) -> Value {
        for proposal in &self.proposals {
            let mut item = json!({"id":proposal.id,"session":self.id,"label":self.label,
                "ip":self.ip.to_string(),"kind":proposal.kind,"text":proposal.text,"expires":self.expires.at});
            match &proposal.phase {
                Phase::Pending => item["state"] = json!("pending"),
                Phase::Review(text) => {
                    item["state"] = json!("review");
                    item["reply"] = json!(text);
                }
                _ => continue,
            }
            pending.push(item);
        }
        json!({"id":self.id,"state":self.status(),"label":self.label,"ip":self.ip.to_string(),
            "expires":self.expires.at,"scopes":self.scopes})
    }

    fn propose(&mut self, input: Propose) -> Api<Value> {
        if !self.approved || !self.scopes.contains(&input.kind.scope()) {
            return Err(Fault::Forbidden);
        }
        if self.proposals.iter().any(Proposal::active) {
            return Err(Fault::Busy);
        }
        if self
            .last_proposal
            .is_some_and(|at| at.elapsed() < Duration::from_secs(5))
        {
            return Err(Fault::Rate);
        }
        let text = &input.text;
        if input.kind == Kind::Chat {
            if text.trim() != text || text.chars().count() > 2000 || !safe_text(text, false) {
                return Err(Fault::Bad);
            }
        } else if !text.is_empty() {
            return Err(Fault::Bad);
        }
        if self.proposals.len() >= HISTORY {
            self.proposals.pop_front();
        }
        self.last_proposal = Some(Instant::now());
        let id = new_id();
        self.proposals.push_back(Proposal {
            id: id.clone(),
            kind: input.kind,
            text: input.text,
            phase: Phase::Pending,
        });
        Ok(json!({"id":id}))
    }
}

struct Rates {
    started: Instant,
    total: u16,
    peers: Vec<(Ipv4Addr, u16, u8)>,
}

impl Default for Rates {
    fn default() -> Self {
        Self {
            started: Instant::now(),
            total: 0,
            peers: vec![],
        }
    }
}

impl Rates {
    fn admit(&mut self, ip: Ipv4Addr, pair: bool) -> bool {
        if self.started.elapsed() >= Duration::from_secs(60) {
            *self = Self::default();
        }
        if !pair {
            self.total = self.total.saturating_add(1);
            if self.total > 240 {
                return false;
            }
        }
        if !self.peers.iter().any(|entry| entry.0 == ip) {
            if self.peers.len() >= 64 {
                return false;
            }
            self.peers.push((ip, 0, 0));
        }
        let Some((_, total, pairs)) = self.peers.iter_mut().find(|r| r.0 == ip) else {
            return false;
        };
        if pair {
            *pairs = pairs.saturating_add(1);
            *pairs <= 5
        } else {
            *total = total.saturating_add(1);
            *total <= 90
        }
    }
}

pub(super) struct Host {
    pub run: String,
    pub project: String,
    pub addr: SocketAddrV4,
    pub gate: Arc<Gate>,
    pub expires: Deadline,
    pub devices: Vec<Device>,
    pub summary: Value,
    rates: Rates,
    invite: Option<Invitation>,
}

impl Host {
    pub fn wants_status(&self) -> bool {
        self.devices
            .iter()
            .any(|d| d.approved && d.scopes.contains(&Scope::Status))
    }

    pub fn new(project: &str, addr: SocketAddrV4, gate: Arc<Gate>) -> Self {
        Self {
            run: new_id(),
            project: project.into(),
            addr,
            gate,
            expires: Deadline::after(HOST_SECONDS),
            devices: vec![],
            summary: Value::Null,
            rates: Rates::default(),
            invite: None,
        }
    }

    pub fn pending(&self) -> usize {
        self.devices
            .iter()
            .map(|d| {
                (!d.approved) as usize
                    + d.proposals
                        .iter()
                        .filter(|p| matches!(p.phase, Phase::Pending | Phase::Review(_)))
                        .count()
            })
            .sum()
    }

    pub fn snapshot(&self) -> Value {
        let mut proposals = Vec::new();
        let sessions = self
            .devices
            .iter()
            .map(|d| d.host_view(&mut proposals))
            .collect::<Vec<_>>();
        json!({"running":true, "origin":format!("https://{}",self.addr),
            "expires":self.expires.at,"pairing":self.invite.as_ref().map(|i|json!({"expires":i.expires.at})),
            "sessions":sessions,"proposals":proposals})
    }

    pub fn expire(&mut self, log: &mut Log) {
        if self.invite.as_ref().is_some_and(|i| i.expires.over()) {
            self.invite = None;
            log.add(&self.project, *self.addr.ip(), "expire");
        }
        self.devices.retain(|device| {
            let live = !device.expires.over();
            if !live {
                log.add(&self.project, device.ip, "expire");
            }
            live
        });
    }

    pub fn invite(&mut self, log: &mut Log) -> Result<Value> {
        ensure!(
            self.devices.len() < DEVICES,
            "Revoca un dispositivo prima di aggiungerne un altro"
        );
        let code = random::<16>()?;
        let expires = self.expires.bound(PAIR_SECONDS);
        self.invite = Some(Invitation {
            hash: digest(&code),
            expires,
        });
        log.add(&self.project, *self.addr.ip(), "invite");
        Ok(json!({"code":code,"expires":expires.at}))
    }

    pub fn clear_invite(&mut self, log: &mut Log) {
        if self.invite.take().is_some() {
            log.add(&self.project, *self.addr.ip(), "cancelInvite");
        }
    }

    pub fn approve_device(
        &mut self,
        session: &str,
        allow: bool,
        scopes: Vec<Scope>,
        log: &mut Log,
    ) -> Result<()> {
        let pos = self
            .devices
            .iter()
            .position(|d| d.id == session && !d.approved)
            .context(EXPIRED)?;
        if !allow {
            let rejected = self.devices.remove(pos);
            log.add(&self.project, rejected.ip, "reject");
            return Ok(());
        }
        let device = &mut self.devices[pos];
        ensure!(
            valid_scopes(&scopes) && scopes.iter().all(|s| device.scopes.contains(s)),
            SCOPES
        );
        device.approved = true;
        device.scopes = scopes;
        device.expires = self.expires.bound(SESSION_SECONDS);
        log.add(&self.project, device.ip, "approve");
        Ok(())
    }

    pub fn revoke(&mut self, session: &str, log: &mut Log) {
        if let Some(pos) = self.devices.iter().position(|d| d.id == session) {
            let device = self.devices.remove(pos);
            log.add(&self.project, device.ip, "revoke");
        }
    }

    pub fn proposal(&mut self, id: &str) -> Result<(Ipv4Addr, &mut Proposal)> {
        for device in &mut self.devices {
            if device.approved
                && !device.expires.over()
                && let Some(p) = device.proposals.iter_mut().find(|p| p.id == id)
            {
                ensure!(device.scopes.contains(&p.kind.scope()), SCOPES);
                return Ok((device.ip, p));
            }
        }
        bail!(EXPIRED)
    }

    pub fn release(&mut self, id: &str, reply: &str, allow: bool, log: &mut Log) -> Result<()> {
        let (ip, p) = self.proposal(id)?;
        let Phase::Review(text) = &p.phase else {
            bail!(EXPIRED)
        };
        ensure!(p.kind == Kind::Chat && text == reply, REPLY);
        p.phase = if allow {
            Phase::Done(Some(text.clone()))
        } else {
            Phase::Rejected
        };
        log.add(&self.project, ip, if allow { "share" } else { "withhold" });
        Ok(())
    }

    pub fn accept_peer(&mut self, ip: Ipv4Addr) -> bool {
        self.rates.admit(ip, false)
    }

    fn pair(&mut self, ip: Ipv4Addr, input: Pair, socket: Option<&Arc<TcpStream>>) -> Api<Value> {
        let code = Zeroizing::new(input.code);
        if !self.rates.admit(ip, true) {
            return Err(Fault::Rate);
        }
        if !valid_label(&input.label) || !valid_scopes(&input.scopes) {
            return Err(Fault::Bad);
        }
        if !hex(&code, 32)
            || !self
                .invite
                .as_ref()
                .is_some_and(|v| !v.expires.over() && v.hash == digest(&code))
        {
            return Err(Fault::Auth);
        }
        if self.devices.len() >= DEVICES {
            return Err(Fault::Busy);
        }
        let token = Zeroizing::new(random::<32>().map_err(|_| Fault::Closed)?);
        let id = new_id();
        let mut device = Device {
            id: id.clone(),
            label: input.label,
            ip,
            token_hash: digest(&token),
            scopes: input.scopes,
            approved: false,
            expires: self.expires.bound(PAIR_SECONDS),
            last_proposal: None,
            proposals: VecDeque::new(),
            streams: vec![],
        };
        device.track(socket);
        self.invite = None;
        self.devices.push(device);
        Ok(json!({"id":id,"token":token.as_str()}))
    }

    pub fn api(
        &mut self,
        ip: Ipv4Addr,
        bearer: &str,
        action: Action,
        socket: Option<&Arc<TcpStream>>,
        log: &mut Log,
    ) -> Api<Value> {
        if self.expires.over() {
            return Err(Fault::Closed);
        }
        self.expire(log);
        if let Action::Pair(input) = action {
            if !bearer.is_empty() {
                return Err(Fault::Bad);
            }
            let result = self.pair(ip, input, socket)?;
            log.add(&self.project, ip, "pair");
            return Ok(result);
        }
        if !hex(bearer, 64) {
            return Err(Fault::Auth);
        }
        let hash = digest(bearer);
        let pos = self
            .devices
            .iter()
            .position(|d| d.ip == ip && d.token_hash == hash)
            .ok_or(Fault::Auth)?;
        if matches!(action, Action::Disconnect) {
            self.devices.remove(pos);
            log.add(&self.project, ip, "disconnect");
            return Ok(json!({"ok":true}));
        }
        let device = &mut self.devices[pos];
        device.track(socket);
        match action {
            Action::State => Ok(device.mobile(&self.summary)),
            Action::Propose(input) => {
                let result = device.propose(input)?;
                log.add(&self.project, ip, "propose");
                Ok(result)
            }
            _ => Err(Fault::Bad),
        }
    }
}
