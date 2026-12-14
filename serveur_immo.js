var express = require("express");
var app = express();
app.listen(8888);

const mysql = require("mysql2");

// Les exemples données sont pour une connexion en local sur la fac
// Le user/database et password sont à modifier...
/*
const connection = mysql.createConnection({
    host: "mysql.etu.umontpellier.fr",
    user: "e...........",
    password: "1234",
    database: "e..........."
  });
*/

const connection = mysql.createConnection({
  host: "127.0.0.1",   // ou "localhost"
  port: 3306,
  user: "root",
  password: "1234",
  database: "IMMO"  // une base qui existe déjà
});
  
connection.connect(error => {
    if (error) throw error;
    console.log("Successfully connected to the database.");
});

app.get('/', function(_, response) {
    response.sendFile('client_immo.html', {root: __dirname});
});

app.get('/pays', function(_, response) {
    let sql = 'select distinct pays from bien;';
    connection.query(sql, function (err, result) {
        if (err) {
            console.error(err);
            return response.status(500).json({ error: err.message });
        }
        console.log("Résultat :", result);
        response.json(result);
    });
});

app.get('/biens/:pays/:type', function(request, response) {
    let pays = request.params.pays;
    let type = request.params.type;
    console.log("/biens/"+pays+"/"+type);
    let where = "";
    let critères = false;
    if (pays != "*" || type != "*") where = " where ";
    if (pays != "*") { critères = true; where += "pays='"+pays+"'"; }
    if (type != "*") {
        if (critères) where += "and "
        where += "type='"+type+"'";
    }
    let sql = 'select * from bien'+where+';';
    console.log(sql);
    connection.query(sql, function (err, result) {
        if (err) {
            console.error(err);
            return response.status(500).json({ error: err.message });
        }
        //console.log("Résultat :", result);
        response.json(result);
    });
});

const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const CLE_SECRETE = "immochagisme_secret";

app.use(express.json());

app.post('/connexion', function(request, response) {
    const mail = request.body.mail;
    const motDePasse = request.body.motDePasse;
    const hash = crypto.createHash("sha256").update(motDePasse).digest("hex");

    const sql = "SELECT * FROM utilisateur WHERE mailUtilisateur = ? AND password = ?";
    connection .query(sql, [mail, hash], function(error, resultats) {
        if (error) {
            response.status(500).json({ message: "Error serveur" });
            return;        
        }
        if (resultats.length === 0) {
            response.status(401).json({ message: "Mail ou mot de passe incorrect" });
            return;
        }
        const jeton = jwt.sign({ mail: mail }, CLE_SECRETE, { expiresIn: "2h" });
        response.json({ message: "Connexion réussie", jeton: jeton, prenom: resultats[0].prenom });
    })
})

app.post('/recherche', function(request, response) {
    const entete = request.headers.authorization;
    if (!entete) {
        response.status(401).json({message: "vous devez être connecté" });
        return;
    } 
    const jeton = entete.split(" ")[1];
    let mail;
    try {
        mail= jwt.verify(jeton, CLE_SECRETE).mail;
    } catch (e) {
        response.status(401).json({ message: "jeton invalide, reconnectez-vous" });
        return;
    }
    
    const sqlMaDispo = "SELECT disponibilite.* FROM disponibilite JOIN bien ON bien.idBien = disponibilite.idBien WHERE bien.mailUtilisateur = ? AND disponibilite.idBienEchange = -1";
    connection.query(sqlMaDispo, [mail], function(error, mesDispos) {
        if (error) {
            console.error(error);
            response.status(500).json({ message: "Errror serveur" });
            return;
        }
        if (mesDispos.length === 0) {
            response.status(400).json({ message: "vous devez d'abord proposer votre logement" });
            return;
        }
        const maDispo = mesDispos[0];
        const pays = request.body.pays;
        const nbJours = request.body.nbJours;
        const type = request.body.type;
        const commune = request.body.commune;
        const quartier = request.body.quartier;

        if (!pays || !nbJours) {
            response.status(400).json({message: "Le pays et le nombre de jours sont obligatoires" });
            return;
        }

        let sqlRecherche = "SELECT bien.*, disponibilite.dateDebut, disponibilite.dateFin, "
            + "DATEDIFF(LEAST(STR_TO_DATE(disponibilite.dateFin, '%y%m%d'), STR_TO_DATE(?, '%y%m%d')), "
            + "GREATEST(STR_TO_DATE(disponibilite.dateDebut, '%y%m%d'), STR_TO_DATE(?, '%y%m%d'))) + 1 AS joursEnCommun "
            + "FROM bien JOIN disponibilite ON bien.idBien = disponibilite.idBien "
            + "WHERE bien.pays = ? AND disponibilite.idBienEchange = -1 AND bien.mailUtilisateur != ?";
        let valeurs = [maDispo.dateFin, maDispo.dateDebut, pays, mail];
        
        if (type) {
            sqlRecherche += " AND bien.type = ?";
            valeurs.push(type);
        }
        if(commune) {
           sqlRecherche += " AND bien.commune = ?";
            valeurs.push(commune);  
        }
        if(quartier) {
             sqlRecherche += " AND bien.quartier = ?";
            valeurs.push(quartier);
        }

        sqlRecherche += " HAVING joursEnCommun >= ?";
        valeurs.push(nbJours);
        
        connection.query(sqlRecherche, valeurs, function(error2, biens) {
            if (error2) {
                console.error(error2);
                response.status(500).json({ message: "Error serveur" });
                return;
            }
            response.json(biens);
        });
    });

});

function verifierJeton(request, response) {
    const entete = request.headers.authorization;
    if(!entete) {
        response.status(401).json({ message: "vous devez connecté" });
        return null;
    }
    try {
        return jwt.verify(entete.split(" ")[1], CLE_SECRETE).mail;
    } catch (e) {
        response.status(401).json({ message: "Jeton invalide, reconnectez-vous" });
        return null;
    }
}

app.post('/selection', function(request, response) {
    const mail = verifierJeton(request, response);
    if (!mail) return;
    const idBienChoisi = request.body.idBien;
    
   const sqlMaDispo = "SELECT disponibilite.* FROM disponibilite JOIN bien ON bien.idBien = disponibilite.idBien WHERE bien.mailUtilisateur = ? AND disponibilite.idBienEchange = -1";
    connection.query(sqlMaDispo, [mail], function(error, mesDispos) {
        if (error) {
            console.error(error);
            response.status(500).json({ message: "Erreur serveur" });
            return;  
        }
        if (mesDispos.length === 0) {
            response.status(400).json({ message: "Vous n'avez pas de disponibilité active" });
            return;   
        }
        const maDispo = mesDispos[0];

        const sqlEchange = "INSERT INTO echange (idBien1, idBien2, dateDebut, dateFin, echangeConfirme) "
            + "SELECT ?, idBien, GREATEST(dateDebut, ?), LEAST(dateFin, ?), 'non' "
            + "FROM disponibilite WHERE idBien = ? AND idBienEchange = -1";
        const valeurs = [maDispo.idBien, maDispo.dateDebut, maDispo.dateFin, idBienChoisi];
        connection.query(sqlEchange, valeurs, function(error2, resultat) {
            if (error2) {
                console.error(error2);
                response.status(500).json({ message: "Erreur serveur" });
                return; 
            }
            if (resultat.affectedRows === 0) {
                response.status(400).json({ message: "Ce bien n'est plus disponible" });
                return; 
            }

            const sqlMaj = "UPDATE disponibilite SET idBienEchange = ? WHERE idDisponibilite = ?";
            connection.query(sqlMaj, [idBienChoisi, maDispo.idDisponibilite], function(error3) {
                if (error3) {
                    console.error(error3);
                    response.status(500).json({ message: "erreur serveur" });
                    return;
                }
                response.json({ message: "Proposition d'échange envoyée !" });
            });
        });
    });
});

app.get('/propositions', function(request, response) {
    const mail = verifierJeton(request, response);
    if (!mail) return;

    const sql = "SELECT echange.idEchange, echange.dateDebut, echange.dateFin, "
        + "bienPropose.type, bienPropose.pays, bienPropose.commune, "
        + "utilisateur.prenom, utilisateur.nom "
        + "FROM echange "
        + "JOIN bien AS monBien ON monBien.idBien = echange.idBien2 "
        + "JOIN bien AS bienPropose ON bienPropose.idBien = echange.idBien1 "
        + "JOIN utilisateur ON utilisateur.mailUtilisateur = bienPropose.mailUtilisateur "
        + "WHERE monBien.mailUtilisateur = ? AND echange.echangeConfirme = 'non'";
    connection.query(sql, [mail], function(error, propositions) {
        if (error) {
            console.error(error);
            response.status(500).json({ message: "Erreur serveur" });
            return;
        }
        response.json(propositions);
    });   
});

app.post('/confirmer', function(request, response) {
    const mail = verifierJeton(request, response);
    if (!mail) return;
    const idEchange = request.body.idEchange;

     const sqlVerif = "SELECT echange.* FROM echange JOIN bien ON bien.idBien = echange.idBien2 "
        + "WHERE echange.idEchange = ? AND bien.mailUtilisateur = ? AND echange.echangeConfirme = 'non'";
    connection.query(sqlVerif, [idEchange, mail], function(error, resultats) {
        if (error) {
            console.error(error);
            response.status(500).json({ message: "Error serveur" });
            return;
        }  
        if (resultats.length === 0) {
            response.status(400).json({ message: "Cette proposition n'existe pas ou n'est pas pour vous" });
            return;    
        }
        const echange = resultats[0];

        connection.query("UPDATE echange SET echangeConfirme = 'oui' WHERE idEchange = ?",
             [echange.idEchange], function(e) { if (e) console.error(e); });
       
        connection.query("UPDATE disponibilite SET echangeConfirme = 'oui' WHERE idBien = ? AND idBienEchange = ?",
            [echange.idBien1, echange.idBien2], function(e) { if (e) console.error(e); });
            
        connection.query("UPDATE disponibilite SET idBienEchange = ?, echangeConfirme = 'oui' WHERE idBien  = ? AND idBienEchange = -1",
                [echange.idBien1, echange.idBien2], function(error2) {
                    if (error2) {
                        console.error(error2);
                        response.status(500).json({ message: "Error serveur" });
                        return;
                    }
                    response.json({ message: "Échange confirmé !" });
        })
   })    
})
app.get('/mesEchanges', function(request, response) {
    const mail = verifierJeton(request, response);
    if(!mail)return;
    const sqlMesEchanges = "SELECT echange.idEchange, echange.dateDebut, echange.dateFin, echange.echangeConfirme, "
        + "autreBien.type, autreBien.pays, autreBien.commune, utilisateur.prenom, utilisateur.nom "
        + "FROM echange "
        + "JOIN bien AS monBien ON monBien.idBien = echange.idBien1 "
        + "JOIN bien AS autreBien ON autreBien.idBien = echange.idBien2 "
        + "JOIN utilisateur ON utilisateur.mailUtilisateur = autreBien.mailUtilisateur "
        + "WHERE monBien.mailUtilisateur = ?";
    connection.query(sqlMesEchanges, [mail], function(error, mesEchanges) {
            if(error) {
                console.error(error);
                response.status(500).json({ message: "Erreur serveur" });
                return;
            }
            response.json(mesEchanges);
     });        
});
app.post('/refuser', function(request, response) {
    const mail = verifierJeton(request, response);
    if (!mail) return;
    const idEchange = request.body.idEchange;
    const sqlVerif = "SELECT echange.* FROM echange JOIN bien ON bien.idBien = echange.idBien2 "
        + "WHERE echange.idEchange = ? AND bien.mailUtilisateur = ? AND echange.echangeConfirme = 'non'";
    connection.query(sqlVerif, [idEchange, mail], function(error, resultat) {
        if(error) {
            console.error(error);
            response.status(500).json({ message: "Error serveur" });
            return;
        } 
        if (resultat.length === 0) {
            response.status(400).json({ message: "Échange introuvable" });
            return;
        } 
        const echange = resultat[0];
        const sqlLiberer = "UPDATE disponibilite SET idBienEchange = -1 WHERE idBien = ? AND idBienEchange = ?";
        connection.query(sqlLiberer, [echange.idBien1, echange.idBien2], function(error2) {
            if (error2) {
                console.error(error2);
                response.status(500).json({ message: "Erreur serveur" });
                return;
            }   
            const sqlSupprimer = "DELETE FROM echange WHERE idEchange = ?";
            connection.query(sqlSupprimer, [idEchange], function(error3) {
                if (error3) {
                    console.error(error3);
                     response.status(500).json({ message: "Erreur serveur" });
                    return;
                }
                response.json({ message: "Échange refusé" });
            });             
        });
    });    
});

app.post('/inscription', function(request, response) {
    const mail = request.body.mail;
    const motDePasse = request.body.motDePasse;
    const nom = request.body.nom;
    const prenom = request.body.prenom;
    if (!mail || !motDePasse || !nom || !prenom) {
        response.status(400).json({ message: "Tous les champs sont obligatoires" });
        return;
    }
    const motDePasseHache = crypto.createHash("sha256").update(motDePasse).digest("hex");
    const sqlInscription = "INSERT INTO utilisateur (mailUtilisateur, password, nom, prenom) VALUES (?, ?, ?, ?)";
    connection.query(sqlInscription, [mail, motDePasseHache, nom, prenom], function(error) {
        if (error) {
            if (error.code === "ER_DUP_ENTRY") {
                response.status(400).json({ message: "Ce mail est déjà utilisé" });
                return;
            }
            console.error(error);
            response.status(500).json({ message: "Error serveur" });
            return;
        }
        response.json({ message: "Compte créé, vous pouvez vous connecter" });

    })
})