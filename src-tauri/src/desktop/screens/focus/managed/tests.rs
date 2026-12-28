//! All native identifiers here are inert integers; no Windows API is called.
use super::*;

pub(in crate::desktop::screens) fn fixture() -> (Target, Review) {
    let area = [-1920, -120, 0, 920];
    let frame = [-1780, 0, -580, 800];
    (
        Target {
            name: "Example".into(),
            source: 11,
            window: 12,
            bounds: [-1920, -120, 1920, 1080],
            identity: super::super::Identity {
                pid: 13,
                thread: 14,
                class: 15,
                created: 16,
            },
        },
        Review {
            geometry: Geometry {
                area,
                normal: frame,
                maximized: false,
                zoom: true,
                resizable: true,
            },
            rect: frame,
            image: "opaque-digest".into(),
            monitor: [-1920, -120, 0, 960],
            work: area,
        },
    )
}

#[test]
fn sensitive_and_ambiguous_names_have_no_management_grant() {
    for name in [
        "",
        "ftp://link",
        "sender\n",
        "a\u{202e}b",
        "PayPal Wallet",
        "Endpoint Security",
        "My Password App",
        "Chrome",
        "powershell",
        "Cmd",
        "Credential UI",
        "Password Vault",
        "RustDesk",
        "1Password",
        "WindowsTerminal",
        "Remote Desktop",
        "Teams",
        "Telegram",
    ] {
        assert!(!identity::ordinary(name), "{name}");
    }
    for name in [
        "Example Editor",
        "CalculatorApp",
        "Paint",
        "Blender",
        "Spreadsheet (x64)",
    ] {
        assert!(identity::ordinary(name));
    }
    let (a, _) = fixture();
    let (mut b, _) = fixture();
    b.window += 1;
    b.name = "eXample".into();
    assert!(unique(&a, [&a].into_iter()));
    assert!(!unique(&a, [&a, &b].into_iter()));
    assert!(!unique(&a, [&b].into_iter()));
    b.name = "Other".into();
    assert!(unique(&a, [&a, &b].into_iter()));
    assert!(!unique(
        &a,
        std::iter::once(&a).chain(std::iter::repeat_n(&b, super::super::LIMIT))
    ));
}

#[test]
fn tile_is_one_destination_even_from_maximized_on_a_negative_origin_display() {
    let (_, review) = fixture();
    let mut shape = review.geometry;
    shape.maximized = true;
    shape.area[2] = -1;
    assert_eq!(shape.desired(Action::Left), Some([-1920, -120, -961, 920]));
    assert_eq!(shape.desired(Action::Right), Some([-961, -120, -1, 920]));
    assert_eq!(shape.desired(Action::Restore), Some(shape.normal));
    assert_eq!(shape.desired(Action::Maximize), None);
    shape.normal = [100, 100, 960, 720];
    assert!(shape.desired(Action::Restore).is_none());
    assert!(fits(shape.desired(Action::Right).unwrap(), shape.area));
    shape.maximized = false;
    shape.normal = shape.half(true).unwrap();
    assert!(shape.desired(Action::Left).is_none());
    assert_eq!(shape.desired(Action::Maximize), Some(shape.normal));
}

#[test]
fn invalid_or_fixed_placements_cannot_request_a_resize() {
    let (_, mut review) = fixture();
    review.geometry.zoom = false;
    review.geometry.resizable = false;
    assert_eq!(review.verbs(), vec![Action::Focus]);
    assert!(edges([i32::MAX, 0, 1280, 720]).is_none());
    assert!(edges([0, 0, -1, 720]).is_none());
    review.geometry.resizable = true;
    for area in [
        [i32::MIN, 0, i32::MAX, 720],
        [0, 0, 719, 500],
        [0, 0, 1920, 379],
        [20, 20, 20, 20],
    ] {
        review.geometry.area = area;
        assert!(review.geometry.half(true).is_none());
        assert!(review.geometry.half(false).is_none());
    }
}

#[test]
fn the_review_binds_the_original_frame_work_area_and_image_identity() {
    let (_, original) = fixture();
    let changes: [fn(&mut Review); 6] = [
        |r| r.geometry.maximized = true,
        |r| r.geometry.normal[0] += 1,
        |r| r.work[2] += 1,
        |r| r.monitor[3] += 1,
        |r| r.rect[0] += 1,
        |r| r.image.push('x'),
    ];
    for change in changes {
        let (_, mut copy) = fixture();
        change(&mut copy);
        assert!(copy != original);
    }
}
