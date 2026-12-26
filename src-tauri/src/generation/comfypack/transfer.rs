use super::*;
use reqwest::{Client, Url, redirect::Policy};

fn cdn(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port_or_known_default() == Some(443)
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
        && matches!(
            url.host_str(),
            Some("release-assets.githubusercontent.com" | "objects.githubusercontent.com")
        )
}

// The only allowed redirect is from this exact pinned browser_download_url
// to GitHub's HTTPS asset delivery hosts. Never persist signed CDN URLs.
pub(crate) fn client(item: &Value) -> Result<(Client, String)> {
    let url = Pin::from_item(item)?.url();
    let origin = url.clone();
    let http = Client::builder()
        .https_only(true)
        .user_agent("EDEN-Carbon/0.1")
        .redirect(Policy::custom(move |attempt| {
            if attempt.previous().len() == 1
                && attempt.previous()[0].as_str() == origin.as_str()
                && cdn(attempt.url())
            {
                attempt.follow()
            } else {
                attempt.error("Destinazione non consentita")
            }
        }))
        .connect_timeout(Duration::from_secs(12))
        .read_timeout(Duration::from_secs(35))
        .build()?;
    Ok((http, url))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asset_delivery_only_allows_the_expected_hosts_and_tls_port() -> Result<()> {
        for good in [
            "https://release-assets.githubusercontent.com/example?key=fixture",
            "https://objects.githubusercontent.com/asset",
        ] {
            assert!(cdn(&Url::parse(good)?));
        }
        for bad in [
            "http://objects.githubusercontent.com/example",
            "https://objects.githubusercontent.com.example.test/file",
            "https://objects.githubusercontent.com:8188/example",
            "https://example.test@release-assets.githubusercontent.com/example",
            "https://github.com/another-repo",
            "https://127.0.0.1/asset",
            "file:///C:/test",
        ] {
            assert!(!cdn(&Url::parse(bad)?));
        }
        Ok(())
    }
}
