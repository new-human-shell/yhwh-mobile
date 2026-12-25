Pod::Spec.new do |s|
  s.name = 'YhwhAgent'
  s.version = '1.0.0'
  s.summary = 'YHWH Mobile agent workshop'
  s.homepage = 'https://github.com/new-human-shell/yhwh-mobile'
  s.author = 'LD'
  s.source = { git: 'https://github.com/new-human-shell/yhwh-mobile.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.0'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = 'ios/*.swift'
  s.resource_bundles = { 'YhwhAgentAssets' => ['android/src/main/assets/agent/*.{html,js,css}'] }
end
