//! Windows owner checks for a process held open by EDEN. No connection is
//! initiated here. Never forward a key, prompt or frame over a different socket.
use anyhow::{Context, Result, bail, ensure};
use std::mem::{align_of, offset_of, size_of};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use windows_sys::Win32::{
    Foundation::ERROR_INSUFFICIENT_BUFFER,
    NetworkManagement::IpHelper::{
        GetExtendedTcpTable, MIB_TCP_STATE_ESTAB, MIB_TCP_STATE_LISTEN,
        MIB_TCPROW_OWNER_PID as Row, MIB_TCPTABLE_OWNER_PID, TCP_TABLE_CLASS,
        TCP_TABLE_OWNER_PID_CONNECTIONS, TCP_TABLE_OWNER_PID_LISTENER,
    },
    Networking::WinSock::AF_INET,
};
use zeroize::Zeroizing;

const ERROR: &str = "Impossibile verificare il processo locale";
const MAX_BUFFER: usize = 4 * 1024 * 1024;
const LOOPBACK: u32 = u32::from_ne_bytes(Ipv4Addr::LOCALHOST.octets());

fn rows(words: &[u32], used: usize) -> Result<&[Row]> {
    let start = offset_of!(MIB_TCPTABLE_OWNER_PID, table);
    let count = *words.first().context(ERROR)? as usize;
    ensure!(
        offset_of!(MIB_TCPTABLE_OWNER_PID, dwNumEntries) == 0
            && used <= std::mem::size_of_val(words)
            && used >= start
            && align_of::<Row>() <= align_of::<u32>()
            && start.is_multiple_of(align_of::<Row>())
            && count <= (used - start) / size_of::<Row>(),
        ERROR
    );
    // SAFETY: the owner PID row consists entirely of native DWORDs. Every
    // bit pattern is valid. The SDK's actual table offset and row stride,
    // initialized storage, alignment, length and borrow are checked above.
    unsafe {
        let first = words.as_ptr().cast::<u8>().add(start).cast::<Row>();
        Ok(std::slice::from_raw_parts(first, count))
    }
}

fn check_table(class: TCP_TABLE_CLASS, accept: impl Fn(&[Row]) -> bool) -> Result<()> {
    // The Windows API returns one IPv4 table. Retain neither rows nor
    // unrelated endpoint details. Retry only bounded table-size races.
    let mut allocation = 16 * 1024;
    for _ in 0..4 {
        ensure!(allocation <= MAX_BUFFER, ERROR);
        let mut words = Zeroizing::new(vec![0u32; allocation.div_ceil(size_of::<u32>())]);
        let mut bytes = (words.len() * size_of::<u32>()) as u32;
        // SAFETY: writable, DWORD-aligned buffer of exactly 'bytes' bytes.
        // The size pointer is separate. No reference is retained by Windows.
        let result = unsafe {
            GetExtendedTcpTable(
                words.as_mut_ptr().cast(),
                &mut bytes,
                0,
                AF_INET as u32,
                class,
                0,
            )
        };
        if result == ERROR_INSUFFICIENT_BUFFER {
            allocation = (bytes as usize).saturating_add(4096);
            continue;
        }
        ensure!(
            result == 0 && accept(rows(words.as_slice(), bytes as usize)?),
            ERROR
        );
        return Ok(());
    }
    bail!(ERROR)
}

fn port(encoded: u32) -> u16 {
    u16::from_be(encoded as u16)
}

fn owns_listener(rows: &[Row], endpoint: u16, pid: u32) -> bool {
    let mut found = rows
        .iter()
        .filter(|r| r.dwState == MIB_TCP_STATE_LISTEN as u32 && port(r.dwLocalPort) == endpoint);
    pid != 0
        && endpoint != 0
        && found
            .next()
            .is_some_and(|r| r.dwOwningPid == pid && r.dwLocalAddr == LOOPBACK)
        && found.next().is_none()
}

fn owns_connection(rows: &[Row], client: u16, server: u16, pid: u32) -> bool {
    let mut found = rows.iter().filter(|r| {
        r.dwState == MIB_TCP_STATE_ESTAB as u32
            && r.dwLocalAddr == LOOPBACK
            && r.dwRemoteAddr == LOOPBACK
            && port(r.dwLocalPort) == server
            && port(r.dwRemotePort) == client
    });
    pid != 0
        && client != 0
        && server != 0
        && client != server
        && found.next().is_some_and(|r| r.dwOwningPid == pid)
        && found.next().is_none()
}

fn local_port(addr: SocketAddr) -> Result<u16> {
    match addr {
        SocketAddr::V4(v4) if *v4.ip() == Ipv4Addr::LOCALHOST && v4.port() != 0 => Ok(v4.port()),
        _ => bail!(ERROR),
    }
}

/// Check an IPv4 listener without opening a connection. Caller keeps the
/// child handle alive. For communication also verify the connected stream.
pub(crate) fn listener(port: u16, pid: u32) -> Result<()> {
    ensure!(port != 0 && pid != 0, ERROR);
    check_table(TCP_TABLE_OWNER_PID_LISTENER, |rows| {
        owns_listener(rows, port, pid)
    })
}

/// Check the reverse (server) tuple of this exact connected IPv4 stream.
pub(crate) fn verify(stream: &TcpStream, pid: u32) -> Result<()> {
    let client = local_port(stream.local_addr().context(ERROR)?)?;
    let server = local_port(stream.peer_addr().context(ERROR)?)?;
    ensure!(pid != 0 && client != server, ERROR);
    check_table(TCP_TABLE_OWNER_PID_CONNECTIONS, |rows| {
        owns_connection(rows, client, server, pid)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn row(pid: u32, local: u16, remote: u16) -> Row {
        Row {
            dwLocalAddr: LOOPBACK,
            dwRemoteAddr: if remote == 0 { 0 } else { LOOPBACK },
            dwLocalPort: local.to_be().into(),
            dwRemotePort: remote.to_be().into(),
            dwOwningPid: pid,
            dwState: if remote == 0 {
                MIB_TCP_STATE_LISTEN as u32
            } else {
                MIB_TCP_STATE_ESTAB as u32
            },
        }
    }

    #[test]
    fn synthetic_owner_checks_are_exact_and_directional() -> Result<()> {
        let listener = row(10, 8060, 0);
        let client = row(90, 51113, 8060);
        let server = row(10, 8060, 51113);
        assert!(owns_listener(&[listener, client, server], 8060, 10));
        assert!(owns_connection(
            &[listener, client, server],
            51113,
            8060,
            10
        ));
        assert!(!owns_connection(&[client], 51113, 8060, 90));
        assert!(!owns_connection(&[server], 51114, 8060, 10));
        assert!(!owns_connection(&[server], 51113, 8060, 11));
        assert!(!owns_connection(&[server, server], 51113, 8060, 10));
        assert!(!owns_listener(&[listener, listener], 8060, 10));
        assert!(!owns_listener(&[listener], 8060, 11));
        let mut wildcard = listener;
        wildcard.dwLocalAddr = 0;
        assert!(!owns_listener(&[wildcard], 8060, 10));
        let mut foreign = server;
        foreign.dwRemoteAddr = 0;
        assert!(!owns_connection(&[foreign], 51113, 8060, 10));
        assert!(local_port("127.0.0.2:8060".parse()?).is_err());
        assert!(local_port("[::1]:8060".parse()?).is_err());
        assert_eq!(local_port("127.0.0.1:8060".parse()?)?, 8060);
        Ok(())
    }

    #[test]
    fn windows_table_rejects_bad_counts_and_partial_rows() -> Result<()> {
        let n = offset_of!(MIB_TCPTABLE_OWNER_PID, table) + size_of::<Row>();
        let mut words = vec![0u32; n.div_ceil(4)];
        words[0] = 1;
        assert_eq!(rows(&words, n)?.len(), 1);
        assert!(rows(&words, n - 1).is_err());
        words[0] = u32::MAX;
        assert!(rows(&words, n).is_err());
        assert!(rows(&[], 0).is_err());
        Ok(())
    }
}
