# Expo generates the iOS project during prebuild. Add a simulator-only UI test
# to that generated project so the test launches the identical Release app.
require 'xcodeproj'

project_path = Dir['ios/*.xcodeproj'].fetch(0)
project = Xcodeproj::Project.open(project_path)
app = project.targets.find { |target| target.product_type == 'com.apple.product-type.application' }
# Seed the fixture after XCTest has installed the Release simulator app. Never
# include the fixture or test launch argument in the device archive.
fixture = project.main_group.new_file(File.expand_path('MixFixture.swift', __dir__))
app.source_build_phase.add_file_reference(fixture)
movie = project.main_group.new_file(File.expand_path('mix-check.mp4', __dir__))
app.resources_build_phase.add_file_reference(movie)
delegate = Dir['ios/*/AppDelegate.swift'].fetch(0)
swift = File.read(delegate)
hook = '    let delegate = ReactNativeDelegate()'
raise 'Cannot seed the generated simulator AppDelegate' unless swift.include?(hook)
File.write(delegate, swift.sub(hook, "    try! seedMixFixture()\n" + hook))

target = project.new_target(:ui_test_bundle, 'WorkshopUITests', :ios, '16.4')
target.add_dependency(app)
target.build_configurations.each do |config|
  config.build_settings.merge!(
    'PRODUCT_NAME' => target.name,
    'PRODUCT_BUNDLE_IDENTIFIER' => 'org.rootenterprise.yhwhmobilemix.uitests',
    'GENERATE_INFOPLIST_FILE' => 'YES',
    'SWIFT_VERSION' => '5.0',
    'TEST_TARGET_NAME' => app.name
  )
end
source = project.main_group.new_file(File.expand_path('WorkshopUITests.swift', __dir__))
target.source_build_phase.add_file_reference(source)
probe = project.new_target(:application, 'MixProbe', :ios, '16.4')
probe.build_configurations.each do |config|
  config.build_settings.merge!(
    'PRODUCT_NAME' => probe.name,
    'PRODUCT_BUNDLE_IDENTIFIER' => 'org.rootenterprise.yhwhmobilemix.testtone',
    'INFOPLIST_FILE' => File.expand_path('MixProbe-Info.plist', __dir__),
    'GENERATE_INFOPLIST_FILE' => 'NO',
    'SWIFT_VERSION' => '5.0',
    'TARGETED_DEVICE_FAMILY' => '1,2'
  )
end
probe_source = project.main_group.new_file(File.expand_path('MixProbe.swift', __dir__))
probe.source_build_phase.add_file_reference(probe_source)
target.add_dependency(probe)
project.save

scheme_path = File.join(project_path, 'xcshareddata', 'xcschemes', "#{app.name}.xcscheme")
scheme = Xcodeproj::XCScheme.new(scheme_path)
scheme.add_test_target(target)
scheme.test_action.build_configuration = 'Release'
scheme.save!
