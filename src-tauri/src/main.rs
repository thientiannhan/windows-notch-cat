// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if windows_notch_cat_lib::try_run_guard() {
        return;
    }
    windows_notch_cat_lib::run();
}
