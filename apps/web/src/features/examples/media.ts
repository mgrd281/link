import type { StaticImageData } from "next/image";

import exActor from "@/assets/examples/ex-actor.jpg";
import exActress from "@/assets/examples/ex-actress.jpg";
import exArabSinger from "@/assets/examples/ex-arab-singer.jpg";
import exBakery from "@/assets/examples/ex-bakery.jpg";
import exBank from "@/assets/examples/ex-bank.jpg";
import exBarber from "@/assets/examples/ex-barber.jpg";
import exCare from "@/assets/examples/ex-care.jpg";
import exChiliScene from "@/assets/examples/ex-chili-scene.jpg";
import exClipBuchanFleece from "@/assets/examples/ex-clip-buchan-fleece.jpg";
import exClipBuchanPuffer from "@/assets/examples/ex-clip-buchan-puffer.jpg";
import exClipBuchanRain from "@/assets/examples/ex-clip-buchan-rain.jpg";
import exClipChiliBowl from "@/assets/examples/ex-clip-chili-bowl.jpg";
import exClipChiliCandles from "@/assets/examples/ex-clip-chili-candles.jpg";
import exClipChiliStones from "@/assets/examples/ex-clip-chili-stones.jpg";
import exComedian from "@/assets/examples/ex-comedian.jpg";
import exCouncillor from "@/assets/examples/ex-councillor.jpg";
import exDentist from "@/assets/examples/ex-dentist.jpg";
import exEngineer from "@/assets/examples/ex-engineer.jpg";
import exFitness from "@/assets/examples/ex-fitness.jpg";
import exFoodCreator from "@/assets/examples/ex-food-creator.jpg";
import exFootballClub from "@/assets/examples/ex-football-club.jpg";
import exFootballerW from "@/assets/examples/ex-footballer-w.jpg";
import exFootballer from "@/assets/examples/ex-footballer.jpg";
import exFounder from "@/assets/examples/ex-founder.jpg";
import exInvestor from "@/assets/examples/ex-investor.jpg";
import exJewelry from "@/assets/examples/ex-jewelry.jpg";
import exLawyer from "@/assets/examples/ex-lawyer.jpg";
import exLogistics from "@/assets/examples/ex-logistics.jpg";
import exLogoBank from "@/assets/examples/ex-logo-bank.png";
import exLogoClub from "@/assets/examples/ex-logo-club.png";
import exLogoLumen from "@/assets/examples/ex-logo-lumen.png";
import exLogoNgo from "@/assets/examples/ex-logo-ngo.png";
import exLogoSonnenkorn from "@/assets/examples/ex-logo-sonnenkorn.png";
import exMakeup from "@/assets/examples/ex-makeup.jpg";
import exMechanic from "@/assets/examples/ex-mechanic.jpg";
import exMotionBarcodeScannen from "@/assets/examples/ex-motion-barcode-scannen.jpg";
import exMotionLagerarbeit from "@/assets/examples/ex-motion-lagerarbeit.jpg";
import exMotionPalettePacken from "@/assets/examples/ex-motion-palette-packen.jpg";
import exMotionWareScannen from "@/assets/examples/ex-motion-ware-scannen.jpg";
import exNgo from "@/assets/examples/ex-ngo.jpg";
import exPainter from "@/assets/examples/ex-painter.jpg";
import exPfElena01 from "@/assets/examples/ex-pf-elena-01.jpg";
import exPfFreya01 from "@/assets/examples/ex-pf-freya-01.jpg";
import exPfFreya02 from "@/assets/examples/ex-pf-freya-02.jpg";
import exPfFreya03 from "@/assets/examples/ex-pf-freya-03.jpg";
import exPfFreya04 from "@/assets/examples/ex-pf-freya-04.jpg";
import exPfFreya05 from "@/assets/examples/ex-pf-freya-05.jpg";
import exPfFreya06 from "@/assets/examples/ex-pf-freya-06.jpg";
import exPfFreya07 from "@/assets/examples/ex-pf-freya-07.jpg";
import exPfInes01 from "@/assets/examples/ex-pf-ines-01.jpg";
import exPfInes02 from "@/assets/examples/ex-pf-ines-02.jpg";
import exPfInes03 from "@/assets/examples/ex-pf-ines-03.jpg";
import exPfInes04 from "@/assets/examples/ex-pf-ines-04.jpg";
import exPfInes05 from "@/assets/examples/ex-pf-ines-05.jpg";
import exPfInes06 from "@/assets/examples/ex-pf-ines-06.jpg";
import exPfInes07 from "@/assets/examples/ex-pf-ines-07.jpg";
import exPfInes08 from "@/assets/examples/ex-pf-ines-08.jpg";
import exPfInes09 from "@/assets/examples/ex-pf-ines-09.jpg";
import exPfJorinde01 from "@/assets/examples/ex-pf-jorinde-01.jpg";
import exPfJorinde02 from "@/assets/examples/ex-pf-jorinde-02.jpg";
import exPfJorinde03 from "@/assets/examples/ex-pf-jorinde-03.jpg";
import exPfJorinde04 from "@/assets/examples/ex-pf-jorinde-04.jpg";
import exPfJorinde05 from "@/assets/examples/ex-pf-jorinde-05.jpg";
import exPfJorinde06 from "@/assets/examples/ex-pf-jorinde-06.jpg";
import exPfJorinde07 from "@/assets/examples/ex-pf-jorinde-07.jpg";
import exPfJorinde08 from "@/assets/examples/ex-pf-jorinde-08.jpg";
import exPfJorinde09 from "@/assets/examples/ex-pf-jorinde-09.jpg";
import exPfJorinde10 from "@/assets/examples/ex-pf-jorinde-10.jpg";
import exPfMerle01 from "@/assets/examples/ex-pf-merle-01.jpg";
import exPfMerle02 from "@/assets/examples/ex-pf-merle-02.jpg";
import exPfMerle03 from "@/assets/examples/ex-pf-merle-03.jpg";
import exPfMerle04 from "@/assets/examples/ex-pf-merle-04.jpg";
import exPfMerle05 from "@/assets/examples/ex-pf-merle-05.jpg";
import exPfMerle06 from "@/assets/examples/ex-pf-merle-06.jpg";
import exPfMerle07 from "@/assets/examples/ex-pf-merle-07.jpg";
import exPfMerle08 from "@/assets/examples/ex-pf-merle-08.jpg";
import exPfMerle09 from "@/assets/examples/ex-pf-merle-09.jpg";
import exPfMerle10 from "@/assets/examples/ex-pf-merle-10.jpg";
import exPfMerle11 from "@/assets/examples/ex-pf-merle-11.jpg";
import exPfMerle12 from "@/assets/examples/ex-pf-merle-12.jpg";
import exPfMerle13 from "@/assets/examples/ex-pf-merle-13.jpg";
import exPfMerle14 from "@/assets/examples/ex-pf-merle-14.jpg";
import exPfMerle15 from "@/assets/examples/ex-pf-merle-15.jpg";
import exPfMerle16 from "@/assets/examples/ex-pf-merle-16.jpg";
import exPfMerle17 from "@/assets/examples/ex-pf-merle-17.jpg";
import exPfMerle18 from "@/assets/examples/ex-pf-merle-18.jpg";
import exPfMerle19 from "@/assets/examples/ex-pf-merle-19.jpg";
import exPfMerle20 from "@/assets/examples/ex-pf-merle-20.jpg";
import exPfMerle21 from "@/assets/examples/ex-pf-merle-21.jpg";
import exPfMerle22 from "@/assets/examples/ex-pf-merle-22.jpg";
import exPfMerle23 from "@/assets/examples/ex-pf-merle-23.jpg";
import exPfRonja01 from "@/assets/examples/ex-pf-ronja-01.jpg";
import exPfRonja02 from "@/assets/examples/ex-pf-ronja-02.jpg";
import exPfRonja03 from "@/assets/examples/ex-pf-ronja-03.jpg";
import exPfRonja04 from "@/assets/examples/ex-pf-ronja-04.jpg";
import exPfRonja05 from "@/assets/examples/ex-pf-ronja-05.jpg";
import exPfRonja06 from "@/assets/examples/ex-pf-ronja-06.jpg";
import exPfRonja07 from "@/assets/examples/ex-pf-ronja-07.jpg";
import exPfRonja08 from "@/assets/examples/ex-pf-ronja-08.jpg";
import exPfRonja09 from "@/assets/examples/ex-pf-ronja-09.jpg";
import exPfRonja10 from "@/assets/examples/ex-pf-ronja-10.jpg";
import exPfRonja11 from "@/assets/examples/ex-pf-ronja-11.jpg";
import exPfRonja12 from "@/assets/examples/ex-pf-ronja-12.jpg";
import exPfRonja13 from "@/assets/examples/ex-pf-ronja-13.jpg";
import exPfRonja14 from "@/assets/examples/ex-pf-ronja-14.jpg";
import exPfRonja15 from "@/assets/examples/ex-pf-ronja-15.jpg";
import exPfRonja16 from "@/assets/examples/ex-pf-ronja-16.jpg";
import exPfRonja17 from "@/assets/examples/ex-pf-ronja-17.jpg";
import exPfRonja18 from "@/assets/examples/ex-pf-ronja-18.jpg";
import exPfRonja19 from "@/assets/examples/ex-pf-ronja-19.jpg";
import exPfRonja20 from "@/assets/examples/ex-pf-ronja-20.jpg";
import exPfTobin01 from "@/assets/examples/ex-pf-tobin-01.jpg";
import exPfTobin02 from "@/assets/examples/ex-pf-tobin-02.jpg";
import exPfTobin03 from "@/assets/examples/ex-pf-tobin-03.jpg";
import exPhotographer from "@/assets/examples/ex-photographer.jpg";
import exPodcast from "@/assets/examples/ex-podcast.jpg";
import exPolitician from "@/assets/examples/ex-politician.jpg";
import exPopStar from "@/assets/examples/ex-pop-star.jpg";
import exRealestate from "@/assets/examples/ex-realestate.jpg";
import exRestaurant from "@/assets/examples/ex-restaurant.jpg";
import exSamiTravels from "@/assets/examples/ex-sami-travels.jpg";
import exStreamer from "@/assets/examples/ex-streamer.jpg";
import exStudent from "@/assets/examples/ex-student.jpg";
import exSweets from "@/assets/examples/ex-sweets.jpg";
import exTravel from "@/assets/examples/ex-travel.jpg";
import exTutor from "@/assets/examples/ex-tutor.jpg";
import exWedding from "@/assets/examples/ex-wedding.jpg";
import exYoga from "@/assets/examples/ex-yoga.jpg";
import exYoutuber from "@/assets/examples/ex-youtuber.jpg";
import ex2AbstractPainting from "@/assets/examples/ex2-abstract-painting.jpg";
import ex2Apartment from "@/assets/examples/ex2-apartment.jpg";
import ex2Beach from "@/assets/examples/ex2-beach.jpg";
import ex2Books from "@/assets/examples/ex2-books.jpg";
import ex2Cake from "@/assets/examples/ex2-cake.jpg";
import ex2CityHall from "@/assets/examples/ex2-city-hall.jpg";
import ex2ConcertCrowd from "@/assets/examples/ex2-concert-crowd.jpg";
import ex2Conference from "@/assets/examples/ex2-conference.jpg";
import ex2Documents from "@/assets/examples/ex2-documents.jpg";
import ex2FilmSet from "@/assets/examples/ex2-film-set.jpg";
import ex2GamingPc from "@/assets/examples/ex2-gaming-pc.jpg";
import ex2Georgia from "@/assets/examples/ex2-georgia.jpg";
import ex2Housing from "@/assets/examples/ex2-housing.jpg";
import ex2Kibbeh from "@/assets/examples/ex2-kibbeh.jpg";
import ex2Maqluba from "@/assets/examples/ex2-maqluba.jpg";
import ex2Meditation from "@/assets/examples/ex2-meditation.jpg";
import ex2Necklace from "@/assets/examples/ex2-necklace.jpg";
import ex2Nurse from "@/assets/examples/ex2-nurse.jpg";
import ex2Park from "@/assets/examples/ex2-park.jpg";
import ex2Penthouse from "@/assets/examples/ex2-penthouse.jpg";
import ex2Pizza from "@/assets/examples/ex2-pizza.jpg";
import ex2PodcastGuest from "@/assets/examples/ex2-podcast-guest.jpg";
import ex2PortraitLight from "@/assets/examples/ex2-portrait-light.jpg";
import ex2Pretzels from "@/assets/examples/ex2-pretzels.jpg";
import ex2RedCarpet from "@/assets/examples/ex2-red-carpet.jpg";
import ex2Ring from "@/assets/examples/ex2-ring.jpg";
import ex2RobotArm from "@/assets/examples/ex2-robot-arm.jpg";
import ex2Smartphones from "@/assets/examples/ex2-smartphones.jpg";
import ex2Stadium from "@/assets/examples/ex2-stadium.jpg";
import ex2Training from "@/assets/examples/ex2-training.jpg";
import ex2WeddingCouple from "@/assets/examples/ex2-wedding-couple.jpg";
import ex2Wine from "@/assets/examples/ex2-wine.jpg";
import ex3AffiliateMan from "@/assets/examples/ex3-affiliate-man.jpg";
import ex3AffiliateWoman from "@/assets/examples/ex3-affiliate-woman.jpg";
import ex3AgencyTeam from "@/assets/examples/ex3-agency-team.jpg";
import ex3Analytics from "@/assets/examples/ex3-analytics.jpg";
import ex3Candle from "@/assets/examples/ex3-candle.jpg";
import ex3Coach from "@/assets/examples/ex3-coach.jpg";
import ex3Coaching from "@/assets/examples/ex3-coaching.jpg";
import ex3Code from "@/assets/examples/ex3-code.jpg";
import ex3Designer from "@/assets/examples/ex3-designer.jpg";
import ex3DeskSetup from "@/assets/examples/ex3-desk-setup.jpg";
import ex3Developer2 from "@/assets/examples/ex3-developer-2.jpg";
import ex3Developer from "@/assets/examples/ex3-developer.jpg";
import ex3GiftBox from "@/assets/examples/ex3-gift-box.jpg";
import ex3Headphones from "@/assets/examples/ex3-headphones.jpg";
import ex3Marketer from "@/assets/examples/ex3-marketer.jpg";
import ex3MobileApp from "@/assets/examples/ex3-mobile-app.jpg";
import ex3Moodboard from "@/assets/examples/ex3-moodboard.jpg";
import ex3Parcel from "@/assets/examples/ex3-parcel.jpg";
import ex3Perfume2 from "@/assets/examples/ex3-perfume-2.jpg";
import ex3Perfume from "@/assets/examples/ex3-perfume.jpg";
import ex3Skincare from "@/assets/examples/ex3-skincare.jpg";
import ex3Sneakers2 from "@/assets/examples/ex3-sneakers-2.jpg";
import ex3Sneakers from "@/assets/examples/ex3-sneakers.jpg";
import ex3SocialMedia from "@/assets/examples/ex3-social-media.jpg";
import ex3Spreadsheet from "@/assets/examples/ex3-spreadsheet.jpg";
import ex3TeacherOnline from "@/assets/examples/ex3-teacher-online.jpg";
import ex3UiSketch from "@/assets/examples/ex3-ui-sketch.jpg";
import ex3Workshop from "@/assets/examples/ex3-workshop.jpg";
import ex4MotionClara from "@/assets/examples/ex4-motion-clara.jpg";
import ex4MotionLina from "@/assets/examples/ex4-motion-lina.jpg";
import ex4MotionMara from "@/assets/examples/ex4-motion-mara.jpg";
import ex4MotionTimo from "@/assets/examples/ex4-motion-timo.jpg";
import ex5AlbumBanner from "@/assets/examples/ex5-album-banner.jpg";
import ex5CoverGlasGold from "@/assets/examples/ex5-cover-glas-gold.jpg";
import ex5CoverLeiseStadt from "@/assets/examples/ex5-cover-leise-stadt.jpg";
import ex5CoverMitternachtsblau from "@/assets/examples/ex5-cover-mitternachtsblau.jpg";
import ex5CoverPlaylist from "@/assets/examples/ex5-cover-playlist.jpg";
import ex5HoodieBlack from "@/assets/examples/ex5-hoodie-black.jpg";
import ex5HoodieWhite from "@/assets/examples/ex5-hoodie-white.jpg";
import ex5NelaVoss from "@/assets/examples/ex5-nela-voss.jpg";
import ex6ClubLasers from "@/assets/examples/ex6-club-lasers.jpg";
import ex6CoverAfterglow from "@/assets/examples/ex6-cover-afterglow.jpg";
import ex6CoverLayal from "@/assets/examples/ex6-cover-layal.jpg";
import ex6Dumbbells from "@/assets/examples/ex6-dumbbells.jpg";
import ex6EliasNavarro from "@/assets/examples/ex6-elias-navarro.jpg";
import ex6FenjaRoth from "@/assets/examples/ex6-fenja-roth.jpg";
import ex6JunoKade from "@/assets/examples/ex6-juno-kade.jpg";
import ex6LayalMansour from "@/assets/examples/ex6-layal-mansour.jpg";
import ex6LouFerreira from "@/assets/examples/ex6-lou-ferreira.jpg";
import ex6NicoHale from "@/assets/examples/ex6-nico-hale.jpg";
import ex6SalmaRahhal from "@/assets/examples/ex6-salma-rahhal.jpg";
import ex6TennisBalls from "@/assets/examples/ex6-tennis-balls.jpg";
import ex6TomasReyes from "@/assets/examples/ex6-tomas-reyes.jpg";
import ex7BookLowTide from "@/assets/examples/ex7-book-low-tide.jpg";
import ex7BookSaltYears from "@/assets/examples/ex7-book-salt-years.jpg";
import ex7BookSpark from "@/assets/examples/ex7-book-spark.jpg";
import ex7Bookshop from "@/assets/examples/ex7-bookshop.jpg";
import ex7CoverYazan from "@/assets/examples/ex7-cover-yazan.jpg";
import ex7KaiMoreno from "@/assets/examples/ex7-kai-moreno.jpg";
import ex7Keyboard from "@/assets/examples/ex7-keyboard.jpg";
import ex7MoritzAlbrecht from "@/assets/examples/ex7-moritz-albrecht.jpg";
import ex7NoahSarkis from "@/assets/examples/ex7-noah-sarkis.jpg";
import ex7NoelAmadi from "@/assets/examples/ex7-noel-amadi.jpg";
import ex7Sunglasses from "@/assets/examples/ex7-sunglasses.jpg";
import ex7TheoBaptiste from "@/assets/examples/ex7-theo-baptiste.jpg";
import ex7Watch from "@/assets/examples/ex7-watch.jpg";
import ex7YazanKhoury from "@/assets/examples/ex7-yazan-khoury.jpg";
import ex7YazanSession from "@/assets/examples/ex7-yazan-session.jpg";
import ex8Arcade from "@/assets/examples/ex8-arcade.jpg";
import ex8ArchBlue from "@/assets/examples/ex8-arch-blue.jpg";
import ex8ArchCubes from "@/assets/examples/ex8-arch-cubes.jpg";
import ex8ArchCurves from "@/assets/examples/ex8-arch-curves.jpg";
import ex8ArchDiagonal from "@/assets/examples/ex8-arch-diagonal.jpg";
import ex8ArchSteps from "@/assets/examples/ex8-arch-steps.jpg";
import ex8ArchWhite from "@/assets/examples/ex8-arch-white.jpg";
import ex8BakeryShop from "@/assets/examples/ex8-bakery-shop.jpg";
import ex8BannerNachtfahrt from "@/assets/examples/ex8-banner-nachtfahrt.jpg";
import ex8Bread from "@/assets/examples/ex8-bread.jpg";
import ex8Cake from "@/assets/examples/ex8-cake.jpg";
import ex8Controller from "@/assets/examples/ex8-controller.jpg";
import ex8Cookies from "@/assets/examples/ex8-cookies.jpg";
import ex8CourseCover from "@/assets/examples/ex8-course-cover.jpg";
import ex8CoverLenzPlaylist from "@/assets/examples/ex8-cover-lenz-playlist.jpg";
import ex8CoverPolarlicht from "@/assets/examples/ex8-cover-polarlicht.jpg";
import ex8CoverSpiegel from "@/assets/examples/ex8-cover-spiegel.jpg";
import ex8Croissant from "@/assets/examples/ex8-croissant.jpg";
import ex8DanaIssa from "@/assets/examples/ex8-dana-issa.jpg";
import ex8Esports from "@/assets/examples/ex8-esports.jpg";
import ex8HoodieGrey from "@/assets/examples/ex8-hoodie-grey.jpg";
import ex8JonasEk from "@/assets/examples/ex8-jonas-ek.jpg";
import ex8Journal from "@/assets/examples/ex8-journal.jpg";
import ex8Keyboard from "@/assets/examples/ex8-keyboard.jpg";
import ex8LemonTart from "@/assets/examples/ex8-lemon-tart.jpg";
import ex8Lenz from "@/assets/examples/ex8-lenz.jpg";
import ex8MiraSol from "@/assets/examples/ex8-mira-sol.jpg";
import ex8NeonDrift from "@/assets/examples/ex8-neon-drift.jpg";
import ex8Retreat from "@/assets/examples/ex8-retreat.jpg";
import ex8Retro from "@/assets/examples/ex8-retro.jpg";
import ex8RinaVex from "@/assets/examples/ex8-rina-vex.jpg";
import ex8SunsetYoga from "@/assets/examples/ex8-sunset-yoga.jpg";
import ex8SweaterWhite from "@/assets/examples/ex8-sweater-white.jpg";
import ex9AppFokuskreis from "@/assets/examples/ex9-app-fokuskreis.png";
import ex9AppKassenklar from "@/assets/examples/ex9-app-kassenklar.png";
import ex9AppPixelnote from "@/assets/examples/ex9-app-pixelnote.png";
import ex9AppSchlafwelle from "@/assets/examples/ex9-app-schlafwelle.png";
import ex9AppSprachfuchs from "@/assets/examples/ex9-app-sprachfuchs.png";
import ex9ArjunMehta from "@/assets/examples/ex9-arjun-mehta.jpg";
import ex9MerveAksoy from "@/assets/examples/ex9-merve-aksoy.jpg";
import ex9SkillVideo from "@/assets/examples/ex9-skill-video.jpg";

/** Pictures of the example gallery (stock photos, see assets/examples/CREDITS.md; logos are original). */
export const exampleMedia = {
  "sample:ex-actor": exActor,
  "sample:ex-actress": exActress,
  "sample:ex-arab-singer": exArabSinger,
  "sample:ex-bakery": exBakery,
  "sample:ex-bank": exBank,
  "sample:ex-barber": exBarber,
  "sample:ex-care": exCare,
  // The drawn hot-stone scene at its frame 0 (a 16:9 band of it, 1920 × 1080), the picture of the feature card that
  // opens Chili Massage's "Massagen & Preise": a Linkyo original illustration, his page only.
  "sample:ex-chili-scene": exChiliScene,
  // The first frames of BUCHAN's own shop clips on Elijah Buchan's preview (/media/motion/buchan-*.mp4).
  "sample:ex-clip-buchan-fleece": exClipBuchanFleece,
  "sample:ex-clip-buchan-puffer": exClipBuchanPuffer,
  "sample:ex-clip-buchan-rain": exClipBuchanRain,
  // The first frames of the three drawn clips in Chili Massage's "Massagen & Preise" (/media/motion/chili-*.mp4, 9:16):
  // Linkyo original illustrations, his page only (not in the motion library).
  "sample:ex-clip-chili-bowl": exClipChiliBowl,
  "sample:ex-clip-chili-candles": exClipChiliCandles,
  "sample:ex-clip-chili-stones": exClipChiliStones,
  "sample:ex-comedian": exComedian,
  "sample:ex-councillor": exCouncillor,
  "sample:ex-dentist": exDentist,
  "sample:ex-engineer": exEngineer,
  "sample:ex-fitness": exFitness,
  "sample:ex-food-creator": exFoodCreator,
  "sample:ex-football-club": exFootballClub,
  "sample:ex-footballer-w": exFootballerW,
  "sample:ex-footballer": exFootballer,
  "sample:ex-founder": exFounder,
  "sample:ex-investor": exInvestor,
  "sample:ex-jewelry": exJewelry,
  "sample:ex-lawyer": exLawyer,
  "sample:ex-logistics": exLogistics,
  "sample:ex-logo-bank": exLogoBank,
  "sample:ex-logo-club": exLogoClub,
  "sample:ex-logo-lumen": exLogoLumen,
  "sample:ex-logo-ngo": exLogoNgo,
  "sample:ex-logo-sonnenkorn": exLogoSonnenkorn,
  "sample:ex-makeup": exMakeup,
  "sample:ex-mechanic": exMechanic,
  "sample:ex-motion-barcode-scannen": exMotionBarcodeScannen,
  "sample:ex-motion-lagerarbeit": exMotionLagerarbeit,
  "sample:ex-motion-palette-packen": exMotionPalettePacken,
  "sample:ex-motion-ware-scannen": exMotionWareScannen,
  "sample:ex-ngo": exNgo,
  "sample:ex-painter": exPainter,
  "sample:ex-pf-elena-01": exPfElena01,
  "sample:ex-pf-freya-01": exPfFreya01,
  "sample:ex-pf-freya-02": exPfFreya02,
  "sample:ex-pf-freya-03": exPfFreya03,
  "sample:ex-pf-freya-04": exPfFreya04,
  "sample:ex-pf-freya-05": exPfFreya05,
  "sample:ex-pf-freya-06": exPfFreya06,
  "sample:ex-pf-freya-07": exPfFreya07,
  "sample:ex-pf-ines-01": exPfInes01,
  "sample:ex-pf-ines-02": exPfInes02,
  "sample:ex-pf-ines-03": exPfInes03,
  "sample:ex-pf-ines-04": exPfInes04,
  "sample:ex-pf-ines-05": exPfInes05,
  "sample:ex-pf-ines-06": exPfInes06,
  "sample:ex-pf-ines-07": exPfInes07,
  "sample:ex-pf-ines-08": exPfInes08,
  "sample:ex-pf-ines-09": exPfInes09,
  "sample:ex-pf-jorinde-01": exPfJorinde01,
  "sample:ex-pf-jorinde-02": exPfJorinde02,
  "sample:ex-pf-jorinde-03": exPfJorinde03,
  "sample:ex-pf-jorinde-04": exPfJorinde04,
  "sample:ex-pf-jorinde-05": exPfJorinde05,
  "sample:ex-pf-jorinde-06": exPfJorinde06,
  "sample:ex-pf-jorinde-07": exPfJorinde07,
  "sample:ex-pf-jorinde-08": exPfJorinde08,
  "sample:ex-pf-jorinde-09": exPfJorinde09,
  "sample:ex-pf-jorinde-10": exPfJorinde10,
  "sample:ex-pf-merle-01": exPfMerle01,
  "sample:ex-pf-merle-02": exPfMerle02,
  "sample:ex-pf-merle-03": exPfMerle03,
  "sample:ex-pf-merle-04": exPfMerle04,
  "sample:ex-pf-merle-05": exPfMerle05,
  "sample:ex-pf-merle-06": exPfMerle06,
  "sample:ex-pf-merle-07": exPfMerle07,
  "sample:ex-pf-merle-08": exPfMerle08,
  "sample:ex-pf-merle-09": exPfMerle09,
  "sample:ex-pf-merle-10": exPfMerle10,
  "sample:ex-pf-merle-11": exPfMerle11,
  "sample:ex-pf-merle-12": exPfMerle12,
  "sample:ex-pf-merle-13": exPfMerle13,
  "sample:ex-pf-merle-14": exPfMerle14,
  "sample:ex-pf-merle-15": exPfMerle15,
  "sample:ex-pf-merle-16": exPfMerle16,
  "sample:ex-pf-merle-17": exPfMerle17,
  "sample:ex-pf-merle-18": exPfMerle18,
  "sample:ex-pf-merle-19": exPfMerle19,
  "sample:ex-pf-merle-20": exPfMerle20,
  "sample:ex-pf-merle-21": exPfMerle21,
  "sample:ex-pf-merle-22": exPfMerle22,
  "sample:ex-pf-merle-23": exPfMerle23,
  "sample:ex-pf-ronja-01": exPfRonja01,
  "sample:ex-pf-ronja-02": exPfRonja02,
  "sample:ex-pf-ronja-03": exPfRonja03,
  "sample:ex-pf-ronja-04": exPfRonja04,
  "sample:ex-pf-ronja-05": exPfRonja05,
  "sample:ex-pf-ronja-06": exPfRonja06,
  "sample:ex-pf-ronja-07": exPfRonja07,
  "sample:ex-pf-ronja-08": exPfRonja08,
  "sample:ex-pf-ronja-09": exPfRonja09,
  "sample:ex-pf-ronja-10": exPfRonja10,
  "sample:ex-pf-ronja-11": exPfRonja11,
  "sample:ex-pf-ronja-12": exPfRonja12,
  "sample:ex-pf-ronja-13": exPfRonja13,
  "sample:ex-pf-ronja-14": exPfRonja14,
  "sample:ex-pf-ronja-15": exPfRonja15,
  "sample:ex-pf-ronja-16": exPfRonja16,
  "sample:ex-pf-ronja-17": exPfRonja17,
  "sample:ex-pf-ronja-18": exPfRonja18,
  "sample:ex-pf-ronja-19": exPfRonja19,
  "sample:ex-pf-ronja-20": exPfRonja20,
  "sample:ex-pf-tobin-01": exPfTobin01,
  "sample:ex-pf-tobin-02": exPfTobin02,
  "sample:ex-pf-tobin-03": exPfTobin03,
  "sample:ex-photographer": exPhotographer,
  "sample:ex-podcast": exPodcast,
  "sample:ex-politician": exPolitician,
  "sample:ex-pop-star": exPopStar,
  "sample:ex-realestate": exRealestate,
  "sample:ex-restaurant": exRestaurant,
  "sample:ex-sami-travels": exSamiTravels,
  "sample:ex-streamer": exStreamer,
  "sample:ex-student": exStudent,
  "sample:ex-sweets": exSweets,
  "sample:ex-travel": exTravel,
  "sample:ex-tutor": exTutor,
  "sample:ex-wedding": exWedding,
  "sample:ex-yoga": exYoga,
  "sample:ex-youtuber": exYoutuber,
  "sample:ex2-abstract-painting": ex2AbstractPainting,
  "sample:ex2-apartment": ex2Apartment,
  "sample:ex2-beach": ex2Beach,
  "sample:ex2-books": ex2Books,
  "sample:ex2-cake": ex2Cake,
  "sample:ex2-city-hall": ex2CityHall,
  "sample:ex2-concert-crowd": ex2ConcertCrowd,
  "sample:ex2-conference": ex2Conference,
  "sample:ex2-documents": ex2Documents,
  "sample:ex2-film-set": ex2FilmSet,
  "sample:ex2-gaming-pc": ex2GamingPc,
  "sample:ex2-georgia": ex2Georgia,
  "sample:ex2-housing": ex2Housing,
  "sample:ex2-kibbeh": ex2Kibbeh,
  "sample:ex2-maqluba": ex2Maqluba,
  "sample:ex2-meditation": ex2Meditation,
  "sample:ex2-necklace": ex2Necklace,
  "sample:ex2-nurse": ex2Nurse,
  "sample:ex2-park": ex2Park,
  "sample:ex2-penthouse": ex2Penthouse,
  "sample:ex2-pizza": ex2Pizza,
  "sample:ex2-podcast-guest": ex2PodcastGuest,
  "sample:ex2-portrait-light": ex2PortraitLight,
  "sample:ex2-pretzels": ex2Pretzels,
  "sample:ex2-red-carpet": ex2RedCarpet,
  "sample:ex2-ring": ex2Ring,
  "sample:ex2-robot-arm": ex2RobotArm,
  "sample:ex2-smartphones": ex2Smartphones,
  "sample:ex2-stadium": ex2Stadium,
  "sample:ex2-training": ex2Training,
  "sample:ex2-wedding-couple": ex2WeddingCouple,
  "sample:ex2-wine": ex2Wine,
  "sample:ex3-affiliate-man": ex3AffiliateMan,
  "sample:ex3-affiliate-woman": ex3AffiliateWoman,
  "sample:ex3-agency-team": ex3AgencyTeam,
  "sample:ex3-analytics": ex3Analytics,
  "sample:ex3-candle": ex3Candle,
  "sample:ex3-coach": ex3Coach,
  "sample:ex3-coaching": ex3Coaching,
  "sample:ex3-code": ex3Code,
  "sample:ex3-designer": ex3Designer,
  "sample:ex3-desk-setup": ex3DeskSetup,
  "sample:ex3-developer-2": ex3Developer2,
  "sample:ex3-developer": ex3Developer,
  "sample:ex3-gift-box": ex3GiftBox,
  "sample:ex3-headphones": ex3Headphones,
  "sample:ex3-marketer": ex3Marketer,
  "sample:ex3-mobile-app": ex3MobileApp,
  "sample:ex3-moodboard": ex3Moodboard,
  "sample:ex3-parcel": ex3Parcel,
  "sample:ex3-perfume-2": ex3Perfume2,
  "sample:ex3-perfume": ex3Perfume,
  "sample:ex3-skincare": ex3Skincare,
  "sample:ex3-sneakers-2": ex3Sneakers2,
  "sample:ex3-sneakers": ex3Sneakers,
  "sample:ex3-social-media": ex3SocialMedia,
  "sample:ex3-spreadsheet": ex3Spreadsheet,
  "sample:ex3-teacher-online": ex3TeacherOnline,
  "sample:ex3-ui-sketch": ex3UiSketch,
  "sample:ex3-workshop": ex3Workshop,
  "sample:ex4-motion-clara": ex4MotionClara,
  "sample:ex4-motion-lina": ex4MotionLina,
  "sample:ex4-motion-mara": ex4MotionMara,
  "sample:ex4-motion-timo": ex4MotionTimo,
  "sample:ex5-album-banner": ex5AlbumBanner,
  "sample:ex5-cover-glas-gold": ex5CoverGlasGold,
  "sample:ex5-cover-leise-stadt": ex5CoverLeiseStadt,
  "sample:ex5-cover-mitternachtsblau": ex5CoverMitternachtsblau,
  "sample:ex5-cover-playlist": ex5CoverPlaylist,
  "sample:ex5-hoodie-black": ex5HoodieBlack,
  "sample:ex5-hoodie-white": ex5HoodieWhite,
  "sample:ex5-nela-voss": ex5NelaVoss,
  "sample:ex6-club-lasers": ex6ClubLasers,
  "sample:ex6-cover-afterglow": ex6CoverAfterglow,
  "sample:ex6-cover-layal": ex6CoverLayal,
  "sample:ex6-dumbbells": ex6Dumbbells,
  "sample:ex6-elias-navarro": ex6EliasNavarro,
  "sample:ex6-fenja-roth": ex6FenjaRoth,
  "sample:ex6-juno-kade": ex6JunoKade,
  "sample:ex6-layal-mansour": ex6LayalMansour,
  "sample:ex6-lou-ferreira": ex6LouFerreira,
  "sample:ex6-nico-hale": ex6NicoHale,
  "sample:ex6-salma-rahhal": ex6SalmaRahhal,
  "sample:ex6-tennis-balls": ex6TennisBalls,
  "sample:ex6-tomas-reyes": ex6TomasReyes,
  "sample:ex7-book-low-tide": ex7BookLowTide,
  "sample:ex7-book-salt-years": ex7BookSaltYears,
  "sample:ex7-book-spark": ex7BookSpark,
  "sample:ex7-bookshop": ex7Bookshop,
  "sample:ex7-cover-yazan": ex7CoverYazan,
  "sample:ex7-kai-moreno": ex7KaiMoreno,
  "sample:ex7-keyboard": ex7Keyboard,
  "sample:ex7-moritz-albrecht": ex7MoritzAlbrecht,
  "sample:ex7-noah-sarkis": ex7NoahSarkis,
  "sample:ex7-noel-amadi": ex7NoelAmadi,
  "sample:ex7-sunglasses": ex7Sunglasses,
  "sample:ex7-theo-baptiste": ex7TheoBaptiste,
  "sample:ex7-watch": ex7Watch,
  "sample:ex7-yazan-khoury": ex7YazanKhoury,
  "sample:ex7-yazan-session": ex7YazanSession,
  "sample:ex8-arcade": ex8Arcade,
  "sample:ex8-arch-blue": ex8ArchBlue,
  "sample:ex8-arch-cubes": ex8ArchCubes,
  "sample:ex8-arch-curves": ex8ArchCurves,
  "sample:ex8-arch-diagonal": ex8ArchDiagonal,
  "sample:ex8-arch-steps": ex8ArchSteps,
  "sample:ex8-arch-white": ex8ArchWhite,
  "sample:ex8-bakery-shop": ex8BakeryShop,
  "sample:ex8-banner-nachtfahrt": ex8BannerNachtfahrt,
  "sample:ex8-bread": ex8Bread,
  "sample:ex8-cake": ex8Cake,
  "sample:ex8-controller": ex8Controller,
  "sample:ex8-cookies": ex8Cookies,
  "sample:ex8-course-cover": ex8CourseCover,
  "sample:ex8-cover-lenz-playlist": ex8CoverLenzPlaylist,
  "sample:ex8-cover-polarlicht": ex8CoverPolarlicht,
  "sample:ex8-cover-spiegel": ex8CoverSpiegel,
  "sample:ex8-croissant": ex8Croissant,
  "sample:ex8-dana-issa": ex8DanaIssa,
  "sample:ex8-esports": ex8Esports,
  "sample:ex8-hoodie-grey": ex8HoodieGrey,
  "sample:ex8-jonas-ek": ex8JonasEk,
  "sample:ex8-journal": ex8Journal,
  "sample:ex8-keyboard": ex8Keyboard,
  "sample:ex8-lemon-tart": ex8LemonTart,
  "sample:ex8-lenz": ex8Lenz,
  "sample:ex8-mira-sol": ex8MiraSol,
  "sample:ex8-neon-drift": ex8NeonDrift,
  "sample:ex8-retreat": ex8Retreat,
  "sample:ex8-retro": ex8Retro,
  "sample:ex8-rina-vex": ex8RinaVex,
  "sample:ex8-sunset-yoga": ex8SunsetYoga,
  "sample:ex8-sweater-white": ex8SweaterWhite,
  "sample:ex9-app-fokuskreis": ex9AppFokuskreis,
  "sample:ex9-app-kassenklar": ex9AppKassenklar,
  "sample:ex9-app-pixelnote": ex9AppPixelnote,
  "sample:ex9-app-schlafwelle": ex9AppSchlafwelle,
  "sample:ex9-app-sprachfuchs": ex9AppSprachfuchs,
  "sample:ex9-arjun-mehta": ex9ArjunMehta,
  "sample:ex9-merve-aksoy": ex9MerveAksoy,
  "sample:ex9-skill-video": ex9SkillVideo,
} satisfies Record<string, StaticImageData>;

/**
 * Portfolio pictures (ex-pf-*): size in px and the focal point as [x, y], each 0 to 1 from the left and the top.
 * Covers are cropped around the focal point on cards. `media_index.py` rebuilds this file without this table:
 * put it back after running that script.
 */
export const portfolioMedia = {
  "sample:ex-pf-elena-01": { width: 1200, height: 1200, focal: [0.54, 0.42] },
  "sample:ex-pf-freya-01": { width: 1200, height: 1200, focal: [0.5, 0.46] },
  "sample:ex-pf-freya-02": { width: 2400, height: 1600, focal: [0.5, 0.55] },
  "sample:ex-pf-freya-03": { width: 2400, height: 1600, focal: [0.5, 0.5] },
  "sample:ex-pf-freya-04": { width: 2400, height: 1200, focal: [0.6, 0.6] },
  "sample:ex-pf-freya-05": { width: 1600, height: 2000, focal: [0.45, 0.5] },
  "sample:ex-pf-freya-06": { width: 2400, height: 1400, focal: [0.5, 0.45] },
  "sample:ex-pf-freya-07": { width: 2400, height: 1600, focal: [0.5, 0.5] },
  "sample:ex-pf-ines-01": { width: 1200, height: 1200, focal: [0.5, 0.45] },
  "sample:ex-pf-ines-02": { width: 1600, height: 1067, focal: [0.42, 0.42] },
  "sample:ex-pf-ines-03": { width: 2400, height: 1600, focal: [0.5, 0.45] },
  "sample:ex-pf-ines-04": { width: 2400, height: 1600, focal: [0.45, 0.5] },
  "sample:ex-pf-ines-05": { width: 2400, height: 1500, focal: [0.5, 0.5] },
  "sample:ex-pf-ines-06": { width: 2400, height: 1150, focal: [0.5, 0.4] },
  "sample:ex-pf-ines-07": { width: 2400, height: 1500, focal: [0.5, 0.4] },
  "sample:ex-pf-ines-08": { width: 2400, height: 1600, focal: [0.4, 0.5] },
  "sample:ex-pf-ines-09": { width: 2400, height: 1400, focal: [0.5, 0.55] },
  "sample:ex-pf-jorinde-01": { width: 1280, height: 1600, focal: [0.5, 0.3] },
  "sample:ex-pf-jorinde-02": { width: 2240, height: 1493, focal: [0.4, 0.58] },
  "sample:ex-pf-jorinde-03": { width: 1067, height: 1600, focal: [0.55, 0.5] },
  "sample:ex-pf-jorinde-04": { width: 1137, height: 1600, focal: [0.45, 0.6] },
  "sample:ex-pf-jorinde-05": { width: 2240, height: 1493, focal: [0.5, 0.5] },
  "sample:ex-pf-jorinde-06": { width: 1067, height: 1600, focal: [0.5, 0.58] },
  "sample:ex-pf-jorinde-07": { width: 1600, height: 1067, focal: [0.6, 0.4] },
  "sample:ex-pf-jorinde-08": { width: 1493, height: 2240, focal: [0.5, 0.66] },
  "sample:ex-pf-jorinde-09": { width: 1600, height: 1067, focal: [0.62, 0.45] },
  "sample:ex-pf-jorinde-10": { width: 1600, height: 1067, focal: [0.35, 0.5] },
  "sample:ex-pf-merle-01": { width: 1200, height: 1200, focal: [0.56, 0.32] },
  "sample:ex-pf-merle-02": { width: 2240, height: 1494, focal: [0.5, 0.55] },
  "sample:ex-pf-merle-03": { width: 2240, height: 1494, focal: [0.5, 0.55] },
  "sample:ex-pf-merle-04": { width: 2240, height: 1493, focal: [0.48, 0.65] },
  "sample:ex-pf-merle-05": { width: 1493, height: 2240, focal: [0.42, 0.45] },
  "sample:ex-pf-merle-06": { width: 1493, height: 2240, focal: [0.5, 0.45] },
  "sample:ex-pf-merle-07": { width: 2240, height: 1493, focal: [0.5, 0.55] },
  "sample:ex-pf-merle-08": { width: 2240, height: 1493, focal: [0.48, 0.55] },
  "sample:ex-pf-merle-09": { width: 2240, height: 1493, focal: [0.6, 0.6] },
  "sample:ex-pf-merle-10": { width: 2240, height: 1493, focal: [0.3, 0.6] },
  "sample:ex-pf-merle-11": { width: 2240, height: 1493, focal: [0.5, 0.55] },
  "sample:ex-pf-merle-12": { width: 2240, height: 1493, focal: [0.5, 0.5] },
  "sample:ex-pf-merle-13": { width: 2240, height: 1493, focal: [0.52, 0.6] },
  "sample:ex-pf-merle-14": { width: 2240, height: 1493, focal: [0.48, 0.5] },
  "sample:ex-pf-merle-15": { width: 2240, height: 1493, focal: [0.55, 0.55] },
  "sample:ex-pf-merle-16": { width: 2240, height: 1493, focal: [0.5, 0.55] },
  "sample:ex-pf-merle-17": { width: 1600, height: 1066, focal: [0.45, 0.5] },
  "sample:ex-pf-merle-18": { width: 1600, height: 1066, focal: [0.5, 0.55] },
  "sample:ex-pf-merle-19": { width: 1067, height: 1600, focal: [0.5, 0.5] },
  "sample:ex-pf-merle-20": { width: 1257, height: 2240, focal: [0.5, 0.3] },
  "sample:ex-pf-merle-21": { width: 898, height: 1600, focal: [0.5, 0.3] },
  "sample:ex-pf-merle-22": { width: 1600, height: 1066, focal: [0.55, 0.55] },
  "sample:ex-pf-merle-23": { width: 1493, height: 2240, focal: [0.45, 0.55] },
  "sample:ex-pf-ronja-01": { width: 1600, height: 1067, focal: [0.62, 0.45] },
  "sample:ex-pf-ronja-02": { width: 2240, height: 1493, focal: [0.3, 0.55] },
  "sample:ex-pf-ronja-03": { width: 1067, height: 1600, focal: [0.5, 0.55] },
  "sample:ex-pf-ronja-04": { width: 2240, height: 1493, focal: [0.55, 0.5] },
  "sample:ex-pf-ronja-05": { width: 1067, height: 1600, focal: [0.47, 0.55] },
  "sample:ex-pf-ronja-06": { width: 2240, height: 1399, focal: [0.62, 0.58] },
  "sample:ex-pf-ronja-07": { width: 1600, height: 1600, focal: [0.48, 0.52] },
  "sample:ex-pf-ronja-08": { width: 2240, height: 1493, focal: [0.62, 0.58] },
  "sample:ex-pf-ronja-09": { width: 1067, height: 1600, focal: [0.45, 0.5] },
  "sample:ex-pf-ronja-10": { width: 2240, height: 1493, focal: [0.42, 0.55] },
  "sample:ex-pf-ronja-11": { width: 1600, height: 1600, focal: [0.5, 0.5] },
  "sample:ex-pf-ronja-12": { width: 1600, height: 1067, focal: [0.45, 0.5] },
  "sample:ex-pf-ronja-13": { width: 2240, height: 1493, focal: [0.5, 0.42] },
  "sample:ex-pf-ronja-14": { width: 1600, height: 1067, focal: [0.62, 0.4] },
  "sample:ex-pf-ronja-15": { width: 1600, height: 1067, focal: [0.63, 0.52] },
  "sample:ex-pf-ronja-16": { width: 1067, height: 1600, focal: [0.5, 0.42] },
  "sample:ex-pf-ronja-17": { width: 1600, height: 1067, focal: [0.5, 0.3] },
  "sample:ex-pf-ronja-18": { width: 1600, height: 1066, focal: [0.5, 0.5] },
  "sample:ex-pf-ronja-19": { width: 1200, height: 1600, focal: [0.5, 0.42] },
  "sample:ex-pf-ronja-20": { width: 1600, height: 1200, focal: [0.5, 0.5] },
  "sample:ex-pf-tobin-01": { width: 1512, height: 1512, focal: [0.5, 0.33] },
  "sample:ex-pf-tobin-02": { width: 1600, height: 1000, focal: [0.45, 0.45] },
  "sample:ex-pf-tobin-03": { width: 1600, height: 1000, focal: [0.62, 0.38] },
} satisfies Partial<
  Record<keyof typeof exampleMedia, { width: number; height: number; focal: [x: number, y: number] }>
>;
