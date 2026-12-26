//! Windows display adapters from DXGI. NVML is optional, loaded from System32 only.
use crate::Service;
use nvml_wrapper::{Nvml, enum_wrappers::device::TemperatureSensor};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
};
use windows::Win32::{
    Graphics::Dxgi::{CreateDXGIFactory1, IDXGIDevice, IDXGIFactory1},
    System::SystemInformation::GetSystemDirectoryW,
};
use windows::core::Interface;

pub struct Hardware {
    pub adapters: Vec<Value>,
    nvml: Option<Nvml>,
}
pub fn system_dir() -> Option<PathBuf> {
    let mut buf = [0u16; 32768];
    // SAFETY: the Windows API receives a buffer of the supplied length and no pointers are retained.
    let n = unsafe { GetSystemDirectoryW(Some(&mut buf)) } as usize;
    if n == 0 || n >= buf.len() {
        return None;
    }
    Some(PathBuf::from(String::from_utf16(&buf[..n]).ok()?))
}
fn enumerate() -> Vec<Value> {
    let mut adapters = Vec::new();
    let mut seen = HashSet::new();
    // SAFETY: all DXGI interfaces are owned by the windows crate and released on this thread.
    unsafe {
        if let Ok(factory) = CreateDXGIFactory1::<IDXGIFactory1>() {
            for index in 0..32 {
                let Ok(adapter) = factory.EnumAdapters1(index) else {
                    break;
                };
                let Ok(desc) = adapter.GetDesc1() else {
                    continue;
                };
                if desc.Flags & 2 != 0
                    || !seen.insert((desc.AdapterLuid.HighPart, desc.AdapterLuid.LowPart))
                {
                    continue;
                }
                let name = String::from_utf16_lossy(&desc.Description)
                    .trim_end_matches('\0')
                    .to_owned();
                let vendor = match desc.VendorId {
                    0x10de => "NVIDIA",
                    0x1002 | 0x1022 => "AMD",
                    0x8086 => "Intel",
                    _ => "Altro",
                };
                let version = adapter
                    .CheckInterfaceSupport(&IDXGIDevice::IID)
                    .ok()
                    .map(|n| {
                        format!(
                            "{}.{}.{}.{}",
                            n >> 48,
                            (n >> 32) & 65535,
                            (n >> 16) & 65535,
                            n & 65535
                        )
                    });
                adapters.push(json!({"name":name,"vendor":vendor,"driver":version,"dedicated":desc.DedicatedVideoMemory,"shared":desc.SharedSystemMemory,"index":index}));
            }
        }
    }
    adapters
}
// Some indirect display drivers create extra DXGI records backed by the same
// NVIDIA device. Keep NVML's physical count for exact names, including twins.
// Preserve every other record when NVML is missing or incomplete.
fn limit_virtual_displays(adapters: &mut Vec<Value>, mut physical: HashMap<String, usize>) {
    adapters.retain(|d| {
        if d["vendor"] != "NVIDIA" {
            return true;
        }
        if let Some(n) = physical.get_mut(d["name"].as_str().unwrap_or_default()) {
            if *n == 0 {
                return false;
            }
            *n -= 1;
        }
        true
    });
}
impl Hardware {
    fn detect() -> Self {
        let mut adapters = enumerate();
        let nvml = if adapters.iter().any(|g| g["vendor"] == "NVIDIA") {
            system_dir().and_then(|dir| {
                let dll = dir.join("nvml.dll");
                if !dll.is_file() {
                    return None;
                }
                Nvml::builder().lib_path(dll.as_os_str()).init().ok()
            })
        } else {
            None
        };
        if let Some(nv) = &nvml {
            let count = nv.device_count().unwrap_or(0);
            let mut physical = HashMap::new();
            for i in 0..count {
                if let Ok(gpu) = nv.device_by_index(i) {
                    if let Ok(name) = gpu.name() {
                        *physical.entry(name.clone()).or_insert(0usize) += 1;
                        if let Some(info) = adapters
                            .iter_mut()
                            .find(|d| d["name"] == name && d["compute"].is_null())
                        {
                            info["driver"] = json!(nv.sys_driver_version().ok());
                            if let Ok(cap) = gpu.cuda_compute_capability() {
                                info["compute"] = json!(format!("{}.{}", cap.major, cap.minor))
                            }
                        }
                    }
                }
            }
            if physical.values().sum::<usize>() == count as usize {
                limit_virtual_displays(&mut adapters, physical);
            }
        }
        Self { adapters, nvml }
    }
    pub fn sample(&self) -> Option<Value> {
        let nv = self.nvml.as_ref()?;
        let d = nv.device_by_index(0).ok()?;
        let memory = d.memory_info().ok()?;
        let util = d.utilization_rates().ok()?;
        if memory.total == 0 || memory.used > memory.total {
            return None;
        }
        Some(
            json!({"name":d.name().ok()?,"driver":nv.sys_driver_version().ok(),"used":memory.used,"total":memory.total,
    "load":util.gpu,"temperature":d.temperature(TemperatureSensor::Gpu).ok(),"watts":d.power_usage().ok().map(|mw|f64::from(mw)/1000.)}),
        )
    }
}
impl Service {
    pub fn machine(&self) -> &Hardware {
        self.hardware.get_or_init(Hardware::detect)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn duplicate_displays_are_not_physical_cards() {
        let n = json!({"name":"A","vendor":"NVIDIA"});
        let other = json!({"name":"A","vendor":"Intel"});
        let mut list = vec![n.clone(), n.clone(), n, other];
        limit_virtual_displays(&mut list, HashMap::new());
        assert_eq!(list.len(), 4);
        limit_virtual_displays(&mut list, HashMap::from([("A".into(), 2)]));
        assert_eq!(list.len(), 3);
        assert_eq!(list[2]["vendor"], "Intel");
    }
}
