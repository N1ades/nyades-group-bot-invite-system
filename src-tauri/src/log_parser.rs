use regex::Regex;
use serde::Serialize;
use std::collections::HashMap;
use std::env;
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::PathBuf;

#[derive(Serialize)]
pub struct InstanceData {
    #[serde(rename = "instanceId")]
    pub instance_id: Option<String>,
    pub players: HashMap<String, String>,
}

fn find_latest_log() -> Result<PathBuf, String> {
    let local_app_data = env::var("LOCALAPPDATA").map_err(|_| "LOCALAPPDATA не найдена")?;

    // Build path: %LOCALAPPDATA%\..\LocalLow\VRChat\VRChat
    let mut log_dir = PathBuf::from(local_app_data);
    log_dir.pop();
    log_dir.push("LocalLow");
    log_dir.push("VRChat");
    log_dir.push("VRChat");

    if !log_dir.exists() {
        return Err("Папка логов VRChat не найдена".to_string());
    }

    let mut latest_file: Option<(PathBuf, std::time::SystemTime)> = None;

    for entry in fs::read_dir(log_dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let file_name = path.file_name().unwrap_or_default().to_string_lossy();

        if file_name.starts_with("output_log_") && file_name.ends_with(".txt") {
            if let Ok(metadata) = entry.metadata() {
                if let Ok(modified) = metadata.modified() {
                    match latest_file {
                        Some((_, current_max)) if modified > current_max => {
                            latest_file = Some((path, modified));
                        }
                        None => {
                            latest_file = Some((path, modified));
                        }
                        _ => {}
                    }
                }
            }
        }
    }

    latest_file
        .map(|(p, _)| p)
        .ok_or_else(|| "Лог VRChat не найден".to_string())
}

pub fn get_current_instance_players() -> Result<InstanceData, String> {
    let log_path = find_latest_log()?;

    let file = File::open(&log_path).map_err(|e| e.to_string())?;
    let reader = BufReader::new(file);

    // Compiling regex outside the loop for performance
    let joining_re = Regex::new(r"\[Behaviour\] Joining (wrld_[^\s]+)").unwrap();
    let joined_re =
        Regex::new(r"\[Behaviour\] OnPlayerJoined (.+?) \((usr_[a-f0-9\-]+)\)").unwrap();
    let left_re = Regex::new(r"\[Behaviour\] OnPlayerLeft .+? \((usr_[a-f0-9\-]+)\)").unwrap();

    let mut instance_id: Option<String> = None;
    let mut players: HashMap<String, String> = HashMap::new();

    for line in reader.lines() {
        let line = match line {
            Ok(l) => l,
            Err(_) => continue, // Skip unreadable lines
        };

        if let Some(caps) = joining_re.captures(&line) {
            instance_id = Some(caps[1].to_string());
            players.clear();
            continue;
        }
        if let Some(caps) = joined_re.captures(&line) {
            players.insert(caps[2].to_string(), caps[1].trim().to_string());
            continue;
        }
        if let Some(caps) = left_re.captures(&line) {
            players.remove(&caps[1]);
        }
    }

    Ok(InstanceData {
        instance_id,
        players,
    })
}
