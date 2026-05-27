// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod log_parser;
mod vrcx;
// You will eventually move your logs-parser and vrcx SQLite logic here as Tauri commands.
#[tauri::command]
fn get_vrcx_cookies() -> Result<String, String> {
    vrcx::load_cookies()
}

#[tauri::command]
fn get_current_instance_players() -> Result<log_parser::InstanceData, String> {
    log_parser::get_current_instance_players()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            get_vrcx_cookies,
            get_current_instance_players
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
