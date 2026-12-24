//! Interpret structured check results with Xmip's own TOML reader.
//! This method never opens a file, runs a module or initiates a probe.
use crate::designer::{Unanswered, ask, parsed};
use crate::runtime::Runtime;
use abi::operate::document::DOCUMENT_READ_ENTRYPOINT;
use serde_json::{Value, json};
use xcore::{Clock, SystemClock};

pub(crate) const METHOD: &str = "xmip/verification";

fn read(runtime: &Runtime, text: &str) -> Result<Value, Unanswered> {
    let source = ask(runtime, DOCUMENT_READ_ENTRYPOINT, text, "")?;
    parsed(&source)
}

pub(crate) fn answer(runtime: &Runtime, params: &Value) -> Result<Value, Unanswered> {
    let text = params["toml"]
        .as_str()
        .ok_or_else(|| Unanswered::Params("Expected TOML".into()))?;
    let data = read(runtime, text)
        .map_err(|_private_input| Unanswered::Refused("Cannot read verification data".into()))?;
    match params["operation"].as_str() {
        Some("report") => {
            let now = u128::try_from(SystemClock.unix_timestamp_nanos()).ok();
            let until = now.and_then(|at| valid_until(&data, params, at));
            Ok(json!({"passed": until.is_some(), "expires":until}))
        }
        Some("probe") => Ok(json!({"passed": conforms(&data, params)})),
        Some("plan") => {
            let text = params["text"]
                .as_str()
                .ok_or_else(|| Unanswered::Params("Expected design".into()))?;
            let design = read(runtime, text)
                .map_err(|_private_input| Unanswered::Refused("Cannot read the design".into()))?;
            Ok(json!({"plan":plan(&data, params, &design)}))
        }
        _ => Err(Unanswered::Params("Unknown verification request".into())),
    }
}

// Require every required node, even when another node has the same resource.
// Additional placements cannot make an unassigned dependency pass.
fn valid_until(report: &Value, request: &Value, now: u128) -> Option<u64> {
    let comparison = &report["comparison"];
    let seconds = request["max_age_seconds"].as_u64().filter(|n| *n > 0)?;
    if report["report"] != "Dependency"
        || report["done"] != "probed"
        || report["node"] != request["node"]
        || !named(&request["cluster"])
        || comparison["cluster"] != request["cluster"]
        || !named(&request["name"])
    {
        return None;
    }
    let resources = comparison["resources"].as_array()?;
    let kind = match request["kind"].as_str() {
        Some("Module") => "Modules",
        Some("Xmip Application") => "Integrations",
        _ => return None,
    };
    let mut matching = resources
        .iter()
        .filter(|row| row["kind"] == kind && row["name"] == request["name"]);
    let resource = matching.next()?;
    if matching.next().is_some() {
        return None;
    }
    let placements = resource["placements"].as_array()?;
    let lifetime = u128::from(seconds) * 1_000_000_000;
    let mut earliest = None;
    for place in placements {
        if place["required"] == "No" {
            continue;
        }
        let at = place["observed_unix_nanos"].as_u64().filter(|n| *n > 0)?;
        let age = now.checked_sub(u128::from(at))?;
        let expiry = u64::try_from((u128::from(at) + lifetime) / 1_000_000).ok()?;
        earliest = Some(earliest.map_or(expiry, |old: u64| old.min(expiry)));
        if age >= lifetime || place["status"] != "Present" || !named(&place["node"]) {
            return None;
        }
        if kind == "Modules" {
            if !named(&request["version"])
                || place["required"] != request["version"]
                || place["installed"] != request["version"]
            {
                return None;
            }
        } else if place["installed"] != "Bound" {
            return None;
        }
    }
    earliest
}

fn named(value: &Value) -> bool {
    value.as_str().is_some_and(|s| !s.trim().is_empty())
}

fn conforms(probe: &Value, request: &Value) -> bool {
    probe["conforms"] == true
        && named(&request["module"])
        && named(&request["version"])
        && probe["module"] == request["module"]
        && probe["module_version"] == request["version"]
        && named(&request["provider"])
        && probe["provider"] == request["provider"]
}

// VS Code lowercases Windows drive letters. Keep every other character
// exact, including the case of names in case-sensitive directories.
fn design_key(path: &str) -> (Option<u8>, &str) {
    if cfg!(windows)
        && let [drive, b':', b'\\' | b'/', ..] = path.as_bytes()
        && drive.is_ascii_alphabetic()
    {
        return (Some(drive.to_ascii_uppercase()), &path[1..]);
    }
    (None, path)
}

#[test]
fn only_windows_drive_case_is_ignored() {
    assert_eq!(design_key("D:/A") == design_key("d:/A"), cfg!(windows));
    assert_ne!(design_key("D:/A"), design_key("D:/a"));
    assert_ne!(design_key("D:/A"), design_key("E:/A"));
}

// Approval belongs to a machine-local profile. The design can select a rule,
// never supply the path to a library, CLI or publication.
fn plan(profile: &Value, request: &Value, design: &Value) -> Option<Value> {
    let resource = &request["resource"];
    let cluster = design["service"]["cluster_name"]
        .as_str()
        .or_else(|| design["service"]["short_name"].as_str())?;
    if cluster.is_empty() || !named(&request["file"]) || !named(&resource["name"]) {
        return None;
    }
    let mut matching = profile["checks"].as_array()?.iter().filter(|rule| {
        rule["design"].as_str().map(design_key) == request["file"].as_str().map(design_key)
            && rule["cluster"] == cluster
            && rule["kind"] == resource["names"]
            && rule["name"] == resource["name"]
            && (rule.get("holder").is_none() || rule["holder"] == resource["holder"])
    });
    let rule = matching.next()?;
    if matching.next().is_some() || !matches!(rule["against"].as_str(), Some("actual" | "mockup")) {
        return None;
    }
    match rule["kind"].as_str()? {
        "Module" => {
            if !named(&rule["version"]) {
                return None;
            }
            let mut scopes = vec![design];
            if let Some(nodes) = design["nodes"].as_object() {
                scopes.extend(nodes.values());
            }
            let mut declarations = scopes
                .into_iter()
                .flat_map(|scope| scope["modules"].as_array().into_iter().flatten())
                .filter(|item| item["name"] == rule["name"]);
            // A restricted binary may have no declaration yet. Only a
            // substitute can be checked in that case.
            let first = declarations.next();
            if first.is_none() && rule["against"] != "mockup" {
                return None;
            }
            for item in first.into_iter().chain(declarations) {
                let identity = &item["manifest"]["identity"];
                if identity["version"] != rule["version"]
                    || (rule["against"] == "actual"
                        && identity["name"] != rule["module"]
                        && rule.get("library").is_some())
                {
                    return None;
                }
            }
        }
        "Xmip Application" => {
            if !design["xmip_applications"]
                .as_array()?
                .iter()
                .any(|app| app["name"] == rule["name"])
            {
                return None;
            }
        }
        _ => return None,
    }
    match (rule.get("library"), rule.get("publication")) {
        (Some(library), None)
            if rule["kind"] == "Module"
                && named(library)
                && named(&rule["provider"])
                && named(&rule["module"]) => {}
        (None, Some(publication))
            if named(publication)
                && named(&rule["node"])
                && rule["max_age_seconds"].as_u64().is_some_and(|age| age > 0) => {}
        _ => return None,
    }
    Some(rule.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_matching_conforming_descriptor_passes() {
        let request = json!({"module":"Convert","provider":"Lab","version":"2.1.0"});
        let mut probe =
            json!({"module":"Convert","provider":"Lab","module_version":"2.1.0","conforms":true});
        assert!(conforms(&probe, &request));
        for key in ["provider", "module", "module_version", "conforms"] {
            let previous = probe[key].take();
            assert!(!conforms(&probe, &request));
            probe[key] = previous;
        }
    }

    #[test]
    fn placements_need_recent_evidence_from_every_required_node() {
        let request = json!({"kind":"Module","name":"Rate","version":"2","node":"A",
            "cluster":"Example","max_age_seconds":1});
        let row = json!({
            "node": "A", "required": "2", "installed": "2",
            "status": "Present", "observed_unix_nanos": 1_000_000_000
        });
        let mut other = row.clone();
        other["node"] = json!("B");
        other["observed_unix_nanos"] = json!(1_500_000_000);
        let mut report = json!({"node":"A","done":"probed","report":"Dependency",
            "comparison":{"cluster":"Example","resources":[{"kind":"Modules","name":"Rate",
            "placements":[row,other,{"node":"C","required":"No","status":"Additional"}]}]}});
        let now = 2_000_000_000;
        assert_eq!(valid_until(&report, &request, now - 1), Some(2000));
        assert!(valid_until(&report, &request, now).is_none());
        assert!(valid_until(&report, &request, 0).is_none());
        for path in [
            "/comparison/cluster",
            "/comparison/resources/0/name",
            "/comparison/resources/0/placements/1/status",
            "/comparison/resources/0/placements/1/installed",
            "/comparison/resources/0/placements/1/observed_unix_nanos",
        ] {
            let previous = report.pointer_mut(path).unwrap().take();
            assert!(valid_until(&report, &request, now - 1).is_none());
            *report.pointer_mut(path).unwrap() = previous;
        }
    }

    #[test]
    fn an_unavailable_module_can_only_be_checked_against_an_explicit_substitute() {
        let design = json!({"service":{"short_name":"Demo"}});
        let request = json!({"file":"Demo.xmip","resource":{"names":"Module","name":"Rate"}});
        let rule = json!({"design":"Demo.xmip","cluster":"Demo","kind":"Module","name":"Rate",
            "library":"library","module":"MockRate","provider":"Lab","version":"2","against":"mockup"});
        let mut profile = json!({"checks":[rule]});
        assert!(plan(&profile, &request, &design).is_some());
        assert!(plan(&json!({"checks":[rule,rule]}), &request, &design).is_none());
        profile["checks"][0]["against"] = json!("actual");
        assert!(plan(&profile, &request, &design).is_none());
    }
}
