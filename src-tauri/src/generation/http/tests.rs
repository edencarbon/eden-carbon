//! Synthetic PNGs and a fixture on an ephemeral IPv4 loopback port. No
//! weights, real ComfyUI service, user files, or encoder are involved.
use super::*;
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    thread::{self, JoinHandle},
};

fn png_with_metadata() -> Vec<u8> {
    rgb_png(1, 1, [11, 22, 33])
}

fn rgb_png(width: u32, height: u32, color: [u8; 3]) -> Vec<u8> {
    let mut bytes = vec![];
    let mut encoder = png::Encoder::new(&mut bytes, width, height);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::Fast);
    encoder
        .add_text_chunk("prompt".into(), "never-export".into())
        .unwrap();
    let mut writer = encoder.write_header().unwrap();
    writer
        .write_image_data(&color.repeat((width * height) as usize))
        .unwrap();
    writer.finish().unwrap();
    bytes
}

#[test]
fn metadata_is_removed_and_pixels_are_retained() {
    let original = png_with_metadata();
    let clean = normalize(&original, 1, 1).unwrap();
    assert!(!clean.windows(12).any(|s| s == b"never-export"));
    let mut decoder = png::Decoder::new(Cursor::new(clean)).read_info().unwrap();
    let mut rgb = [0; 3];
    decoder.next_frame(&mut rgb).unwrap();
    assert_eq!(rgb, [11, 22, 33]);
    assert!(normalize(&original, 2, 1).is_err());
    assert!(normalize(&original[..16], 1, 1).is_err());
    assert!(normalize(b"not png", 1, 1).is_err());
    assert!(normalize(&original, 833, 1).is_err());
}

struct Reply {
    status: &'static str,
    headers: &'static str,
    bytes: Vec<u8>,
}

fn reply(data: Value) -> Reply {
    Reply {
        status: "200 OK",
        headers: "Content-Type: application/json",
        bytes: serde_json::to_vec(&data).unwrap(),
    }
}

type Traffic = Vec<(String, Value)>;

fn fixture(replies: Vec<Reply>) -> (Http, JoinHandle<Traffic>) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    listener.set_nonblocking(true).unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = thread::spawn(move || {
        let mut traffic = vec![];
        for reply in replies {
            let deadline = Instant::now() + Duration::from_secs(5);
            let (mut client, _) = loop {
                match listener.accept() {
                    Ok(pair) => break pair,
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        assert!(Instant::now() < deadline, "Missing local request");
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err(e) => panic!("{e}"),
                }
            };
            client.set_nonblocking(false).unwrap();
            client
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            client
                .set_write_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let mut reader = BufReader::new(&client);
            let mut request = String::new();
            reader.read_line(&mut request).unwrap();
            let mut length = 0usize;
            loop {
                let mut line = String::new();
                assert!(reader.read_line(&mut line).unwrap() > 0);
                if line == "\r\n" {
                    break;
                }
                if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                    length = value.trim().parse().unwrap();
                    assert!(length <= 64 * 1024);
                }
            }
            let mut data = vec![0; length];
            reader.read_exact(&mut data).unwrap();
            drop(reader);
            let value = if length == 0 {
                Value::Null
            } else {
                serde_json::from_slice(&data).unwrap()
            };
            traffic.push((request.trim_end().to_owned(), value));
            let header = format!(
                "HTTP/1.1 {}\r\n{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                reply.status,
                reply.headers,
                reply.bytes.len()
            );
            client.write_all(header.as_bytes()).unwrap();
            client.write_all(&reply.bytes).unwrap();
        }
        traffic
    });
    (Http::new(port, None).unwrap(), server)
}

fn ack(job: &Job) -> Reply {
    reply(json!({"prompt_id":job.id,"number":1,"node_errors":{}}))
}

fn history(job: &Job, filename: &str) -> Reply {
    let image = json!({"filename":filename,"subfolder":"","type":"output"});
    image_history(job, &[image])
}

fn image_history(job: &Job, images: &[Value]) -> Reply {
    let mut response = json!({});
    response[&job.id] = json!({
        "status":{"completed":true,"status_str":"success"},
        "outputs":{"9":{"images":images}}
    });
    reply(response)
}

#[test]
fn transport_does_not_follow_redirects_or_decode_other_content() {
    let job = Job::new("x", "y");
    let (api, server) = fixture(vec![
        Reply {
            status: "307 Temporary Redirect",
            headers: "Content-Type: application/json\r\nLocation: /wrong",
            bytes: b"{}".to_vec(),
        },
        Reply {
            status: "200 OK",
            headers: "Content-Type: application/json\r\nContent-Encoding: gzip",
            bytes: b"{}".to_vec(),
        },
    ]);
    assert_eq!(api.address().to_string(), format!("127.0.0.1:{}", api.port));
    assert!(api.get(&job, "/system_stats").is_err());
    assert!(api.get(&job, "/prompt").is_err());
    let seen = server.join().unwrap();
    assert_eq!(seen[0].0, "GET /system_stats HTTP/1.1");
    assert_eq!(seen[1].0, "GET /prompt HTTP/1.1");
}

#[test]
fn malformed_paths_never_connect_and_ambiguous_types_or_large_bodies_are_rejected() {
    let job = Job::new("x", "y");
    let (api, server) = fixture(vec![
        Reply {
            status: "200 OK",
            headers: "Content-Type: application/json\r\nContent-Type: text/plain",
            bytes: b"{}".to_vec(),
        },
        reply(json!({"more":true})),
    ]);
    for path in [
        "",
        "system_stats",
        "//example.invalid",
        "https://example.invalid/",
    ] {
        assert_eq!(api.get(&job, path).unwrap_err().to_string(), INVALID);
    }
    assert_eq!(api.get(&job, "/system_stats").unwrap_err().to_string(), BAD);
    assert_eq!(
        api.body("/prompt", None, "application/json", 2, Some(&job))
            .unwrap_err()
            .to_string(),
        TOO_BIG
    );
    let seen = server.join().unwrap();
    assert_eq!(seen.len(), 2);
    assert_eq!(seen[0].0, "GET /system_stats HTTP/1.1");
    assert_eq!(seen[1].0, "GET /prompt HTTP/1.1");
}

#[test]
fn revocation_stops_a_stalled_reply_before_the_transport_timeout() {
    let job = Arc::new(Job::new("x", "y"));
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let api = Http::new(listener.local_addr().unwrap().port(), None).unwrap();
    let revoked = job.clone();
    let (done, finish) = std::sync::mpsc::channel::<()>();
    let server = thread::spawn(move || {
        let (client, _) = listener.accept().unwrap();
        client
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        let mut reader = BufReader::new(&client);
        let mut line = String::new();
        reader.read_line(&mut line).unwrap();
        assert_eq!(line, "GET /system_stats HTTP/1.1\r\n");
        revoked.revoked.store(true, SeqCst);
        let started = Instant::now();
        // Keep the connection open with no response at all.
        finish.recv_timeout(Duration::from_secs(4)).unwrap();
        started.elapsed()
    });
    let result = api.get(&job, "/system_stats");
    done.send(()).unwrap();
    assert!(server.join().unwrap() < Duration::from_secs(3));
    assert_eq!(result.unwrap_err().to_string(), STOPPED);
}

#[test]
fn exactly_one_submission_and_a_normalized_download() {
    let job = Job::new("x", "y");
    let filename = format!("{}_00001_.png", recipes::prefix(&job.id));
    let (api, server) = fixture(vec![
        ack(&job),
        history(&job, &filename),
        Reply {
            status: "200 OK",
            headers: "Content-Type: image/png",
            bytes: png_with_metadata(),
        },
    ]);
    let mut sample = Recipe::Image.sample();
    // Transport-only fixture. The IPC layer separately rejects 1x1 recipes.
    sample.prompt = "a paper boat".into();
    sample.width = 1;
    sample.height = 1;
    let frames = api
        .generate(&job, Recipe::Image, &sample, || Ok(()))
        .unwrap();
    assert_eq!(frames.pngs.len(), 1);
    assert_eq!(
        frames.pngs[0],
        normalize(&png_with_metadata(), 1, 1).unwrap()
    );
    let seen = server.join().unwrap();
    assert_eq!(seen[0].0, "POST /prompt HTTP/1.1");
    assert_eq!(seen[0].1["prompt_id"], job.id);
    assert_eq!(seen[0].1["prompt"]["5"]["inputs"]["text"], sample.prompt);
    assert_eq!(seen[1].0, format!("GET /history/{} HTTP/1.1", job.id));
    assert_eq!(
        seen[2].0,
        format!("GET /view?filename={filename}&type=output&subfolder= HTTP/1.1")
    );
}

fn video_fixture(job: &Job) -> (Options, Vec<Value>) {
    let mut sample = Recipe::Video.sample();
    sample.prompt = "A paper boat pauses in the stream".into();
    assert_eq!((sample.width, sample.height, sample.frames), (512, 288, 17));
    let prefix = recipes::prefix(&job.id);
    let images = (1..=17)
        .map(|n| {
            let filename = format!("{prefix}_{n:05}_.png");
            json!({"filename":filename,"subfolder":"","type":"output"})
        })
        .collect();
    (sample, images)
}

fn video_frame(sample: &Options, tag: u8) -> Reply {
    Reply {
        status: "200 OK",
        headers: "Content-Type: image/png",
        bytes: rgb_png(sample.width, sample.height, [tag, 22, 33]),
    }
}

#[test]
fn video_downloads_all_17_frames_in_order_including_identical_pixels() {
    let job = Job::new("x", "y");
    let (sample, images) = video_fixture(&job);
    // Two distinct filenames have the same pixels during a pause.
    let tags = [
        19, 3, 5, 8, 24, 2, 91, 77, 77, 20, 33, 99, 14, 23, 10, 1, 42,
    ];
    let mut replies = vec![ack(&job), image_history(&job, &images)];
    replies.extend(tags.map(|tag| video_frame(&sample, tag)));
    let (api, server) = fixture(replies);
    let frames = api
        .generate(&job, Recipe::Video, &sample, || Ok(()))
        .unwrap();
    let seen = server.join().unwrap();
    assert_eq!(seen.len(), 19);
    assert_eq!(seen[0].0, "POST /prompt HTTP/1.1");
    assert_eq!(seen[0].1["prompt_id"], job.id);
    let graph = &seen[0].1["prompt"];
    assert_eq!(graph["2"]["class_type"], "EmptyHunyuanLatentVideo");
    assert_eq!(graph["2"]["inputs"]["length"], 17);
    let prefix = recipes::prefix(&job.id);
    assert_eq!(graph["9"]["inputs"]["filename_prefix"], prefix);
    assert_eq!(seen[1].0, format!("GET /history/{} HTTP/1.1", job.id));
    assert_eq!((frames.width, frames.height), (512, 288));
    assert_eq!(frames.pngs.len(), 17);
    let mut pixels = vec![0; 512 * 288 * 3];
    for (i, tag) in tags.into_iter().enumerate() {
        let filename = format!("{prefix}_{:05}_.png", i + 1);
        assert_eq!(
            seen[i + 2].0,
            format!("GET /view?filename={filename}&type=output&subfolder= HTTP/1.1")
        );
        let png = &frames.pngs[i];
        assert!(!png.windows(12).any(|s| s == b"never-export"));
        let mut reader = png::Decoder::new(Cursor::new(png)).read_info().unwrap();
        let frame = reader.next_frame(&mut pixels).unwrap();
        assert_eq!((frame.width, frame.height), (512, 288));
        let matches = pixels.chunks_exact(3).all(|p| p == [tag, 22, 33]);
        assert!(matches, "{filename}");
    }
}

#[test]
fn video_rejects_bad_history_before_any_frame_download() {
    let job = Job::new("x", "y");
    let (sample, images) = video_fixture(&job);
    let mut duplicate = images.clone();
    duplicate[16] = images[15].clone();
    let mut reordered = images.clone();
    reordered.swap(15, 16);
    let mut foreign = images.clone();
    foreign[16]["subfolder"] = json!("elsewhere");
    for bad in [&duplicate[..], &reordered[..], &foreign[..], &images[..16]] {
        let (api, server) = fixture(vec![ack(&job), image_history(&job, bad)]);
        let error = api
            .generate(&job, Recipe::Video, &sample, || Ok(()))
            .err()
            .unwrap();
        assert_eq!(error.to_string(), BAD);
        let seen = server.join().unwrap();
        assert_eq!(seen.len(), 2);
        assert_eq!(seen[1].0, format!("GET /history/{} HTTP/1.1", job.id));
    }
}

#[test]
fn video_rejects_a_wrong_size_png_after_a_valid_frame() {
    let job = Job::new("x", "y");
    let (sample, images) = video_fixture(&job);
    let (api, server) = fixture(vec![
        ack(&job),
        image_history(&job, &images),
        video_frame(&sample, 7),
        Reply {
            status: "200 OK",
            headers: "Content-Type: image/png",
            bytes: png_with_metadata(),
        },
    ]);
    let error = api
        .generate(&job, Recipe::Video, &sample, || Ok(()))
        .err()
        .unwrap();
    assert_eq!(error.to_string(), OUTPUT);
    let seen = server.join().unwrap();
    assert_eq!(seen.len(), 4);
    let second = "_00002_.png&type=output&subfolder= HTTP/1.1";
    assert!(seen[3].0.ends_with(second));
}

#[test]
fn path_from_history_is_never_followed() {
    let job = Job::new("x", "y");
    let (api, server) = fixture(vec![ack(&job), history(&job, "../other.png")]);
    let error = api
        .generate(&job, Recipe::Image, &Recipe::Image.sample(), || Ok(()))
        .err()
        .unwrap();
    assert_eq!(error.to_string(), BAD);
    assert_eq!(server.join().unwrap().len(), 2);
}

#[test]
fn pressure_or_mismatched_response_can_only_cancel_the_native_job() {
    for wrong_id in [false, true] {
        let job = Job::new("x", "y");
        let first = if wrong_id {
            reply(json!({"prompt_id":"other","number":1,"node_errors":{}}))
        } else {
            ack(&job)
        };
        let (api, server) = fixture(vec![first, reply(json!({"cancelled":true}))]);
        let res = api.generate(&job, Recipe::Image, &Recipe::Image.sample(), || {
            bail!("pressure")
        });
        assert!(res.is_err());
        let seen = server.join().unwrap();
        assert_eq!(seen[0].0, "POST /prompt HTTP/1.1");
        assert_eq!(
            seen[1].0,
            format!("POST /api/jobs/{}/cancel HTTP/1.1", job.id)
        );
        assert_eq!(seen[1].1, json!({}));
    }
}
